import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import { generateText } from '../llm.js';
import { recordApiUsage } from '../models/orgModel.js';
import { retrieveTenantCatalog } from '../services/orgCatalogService.js';
import { listAllRecipesFromDb } from '../models/recipeModel.js';

const v1RecommendSchema = z.object({
  category: z.enum(['recipes', 'fashion', 'travel']).default('recipes'),
  preferences: z.record(z.string(), z.any()).optional().default({}),
  freeText: z.string().max(1000).optional().default(''),
  language: z.enum(['en', 'ur', 'hinglish']).optional().default('en'),
});

export function createV1Router({ getDb, apiKeyAuth, generateValidatedRecommendations, deps = {} }) {
  const router = express.Router();

  router.options('/recommend', (req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    }
    return res.status(204).end();
  });

  router.post('/recommend', apiKeyAuth, async (req, res) => {
    const startedAt = Date.now();
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const parsed = v1RecommendSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const latencyMs = Date.now() - startedAt;
      recordApiUsage(getDb(), {
        orgId: req.org.id,
        apiKeyId: req.apiKey.id,
        endpoint: '/api/v1/recommend',
        method: 'POST',
        statusCode: 400,
        latencyMs,
        requestId,
      });
      return res.status(400).json({
        requestId,
        apiVersion: 'v1',
        error: {
          code: 'validation_error',
          message: parsed.error.issues[0]?.message || 'Invalid request body.',
        },
      });
    }

    const db = getDb();
    const { category, preferences, freeText, language } = parsed.data;

    try {
      // 1. Tenant-scoped BYO catalog retrieval ONLY for req.org.id
      const catalogMatches = await retrieveTenantCatalog(db, {
        orgId: req.org.id,
        category,
        queryText: freeText,
        embedFn: deps.embedText,
        limit: 8,
      });

      if (catalogMatches.length > 0) {
        let recommendations = [];
        let tokensUsed = 0;

        try {
          const llmFn = deps.generateText || generateText;
          const langNote =
            language === 'ur'
              ? 'Respond in Urdu (Arabic script).'
              : language === 'hinglish'
              ? 'Respond in Hinglish (Roman Urdu).'
              : 'Respond in English.';

          const system = `You are a B2B lifestyle recommendation API for "${req.org.name}". ${langNote} Recommend ONLY from the provided tenant catalog items in JSON: {"recommendations":[{"title":"...","description":"...","pricePkr":0,"tags":[],"whyRecommended":"..."}]}.`;
          const user = `Preferences: ${JSON.stringify(preferences)}\nQuery: ${freeText}\nTenant Catalog:\n${catalogMatches
            .map(
              (c, idx) =>
                `${idx + 1}. ${c.title} (${c.category}, PKR ${c.pricePkr ?? 'N/A'}) - ${c.description} [${c.tags.join(', ')}]`
            )
            .join('\n')}`;

          const raw = await llmFn({ system, user, responseMimeType: 'application/json' });
          tokensUsed = Math.ceil((system.length + user.length + raw.length) / 4);
          const parsedJson = JSON.parse(raw);
          if (Array.isArray(parsedJson?.recommendations) && parsedJson.recommendations.length > 0) {
            recommendations = parsedJson.recommendations;
          }
        } catch {
          // Deterministic catalog fallback when LLM is unavailable
          recommendations = catalogMatches.slice(0, 3).map((c) => ({
            title: c.title,
            description: c.description,
            pricePkr: c.pricePkr,
            tags: c.tags,
            whyRecommended: `Matched from ${req.org.name}'s ${category} catalog.`,
          }));
        }

        const latencyMs = Date.now() - startedAt;
        recordApiUsage(db, {
          orgId: req.org.id,
          apiKeyId: req.apiKey.id,
          endpoint: '/api/v1/recommend',
          method: 'POST',
          statusCode: 200,
          latencyMs,
          tokensUsed,
          costUsd: Math.round((tokensUsed * 0.0000003) * 1e6) / 1e6,
          requestId,
        });

        return res.json({
          requestId,
          apiVersion: 'v1',
          orgId: req.org.id,
          source: 'org_catalog',
          language,
          recommendations,
        });
      }

      // 2. No tenant catalog matches: fallback to public Pakistani dataset only if enabled
      if (!req.org.fallbackToPublic) {
        const latencyMs = Date.now() - startedAt;
        recordApiUsage(db, {
          orgId: req.org.id,
          apiKeyId: req.apiKey.id,
          endpoint: '/api/v1/recommend',
          method: 'POST',
          statusCode: 200,
          latencyMs,
          requestId,
        });
        return res.json({
          requestId,
          apiVersion: 'v1',
          orgId: req.org.id,
          source: 'org_catalog',
          language,
          recommendations: [],
          note: 'No items found in organization catalog and public dataset fallback is disabled.',
        });
      }

      const dbRecipes = category === 'recipes' ? listAllRecipesFromDb(db) : null;
      const publicData = await generateValidatedRecommendations(
        {
          category,
          preferences,
          freeText,
          feedback: { liked: [], disliked: [] },
          requestId,
          dbRecipes,
        },
        deps
      );

      const latencyMs = Date.now() - startedAt;
      recordApiUsage(db, {
        orgId: req.org.id,
        apiKeyId: req.apiKey.id,
        endpoint: '/api/v1/recommend',
        method: 'POST',
        statusCode: 200,
        latencyMs,
        requestId,
      });

      return res.json({
        requestId,
        apiVersion: 'v1',
        orgId: req.org.id,
        source: 'public_dataset',
        language,
        recommendations: publicData.recommendations || [],
        retrievalFallback: Boolean(publicData.retrievalFallback),
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      recordApiUsage(db, {
        orgId: req.org.id,
        apiKeyId: req.apiKey.id,
        endpoint: '/api/v1/recommend',
        method: 'POST',
        statusCode: 500,
        latencyMs,
        requestId,
      });
      return res.status(500).json({
        requestId,
        apiVersion: 'v1',
        error: { code: 'internal_error', message: err?.message || 'Recommendation failed.' },
      });
    }
  });

  return router;
}
