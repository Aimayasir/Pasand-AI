import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { generateText, scrubKey } from './llm.js';
import {
  buildSystemPrompt,
  buildUserPrompt,
  buildRepairPrompt,
  buildRecipesRagSystemPrompt,
  buildRecipesRagUserPrompt,
  buildSourceIdRepairPrompt,
  buildTasteProfileSystemPrompt,
  buildTasteProfileUserPrompt,
  buildTasteProfileRepairPrompt,
} from './prompt.js';
import {
  schemaForCategory,
  tasteProfileSchema,
  VALID_CATEGORIES,
} from './schemas.js';
import { retrieveRecipes } from './rag/recipes.js';
import { recipeViolatesDietaryRules } from './rag/diet.js';
import { computeRecipeCost } from './rag/cost.js';

const PORT = Number(process.env.PORT) || 3001;

const KNOWN_FALLBACK_REASONS = new Set([
  'index_missing',
  'index_model_mismatch',
  'index_stale',
  'embed_failed',
  'no_hits',
  'hard_filter_empty',
  'low_similarity',
  'cuisine_out_of_dataset',
]);

function normalizeFallbackReason(reason, hadError = false) {
  if (reason && KNOWN_FALLBACK_REASONS.has(reason)) return reason;
  if (reason === 'empty_index') return 'no_hits';
  return hadError ? 'embed_failed' : 'no_hits';
}

function extractJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Empty LLM response.');
  }

  let cleaned = rawText.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const objectStart = cleaned.indexOf('{');
  const objectEnd = cleaned.lastIndexOf('}');
  if (objectStart === -1 || objectEnd <= objectStart) {
    throw new Error('LLM response did not contain a JSON object.');
  }

  const slice = cleaned.slice(objectStart, objectEnd + 1);
  try {
    return JSON.parse(slice);
  } catch {
    return JSON.parse(slice.replace(/,\s*([}\]])/g, '$1'));
  }
}

function normalizeFeedbackPayload(feedback) {
  if (!feedback || typeof feedback !== 'object' || Array.isArray(feedback)) {
    return { liked: [], disliked: [] };
  }

  const normalizeList = (list) => {
    if (!Array.isArray(list)) return [];
    return list
      .map((item) => {
        if (typeof item === 'string') {
          const title = item.trim().slice(0, 80);
          return title ? { title, tags: [] } : null;
        }
        if (item && typeof item === 'object') {
          const title = String(item.title || '').trim().slice(0, 80);
          if (!title) return null;
          const tags = Array.isArray(item.tags)
            ? item.tags
                .map((t) => (typeof t === 'string' ? t.trim() : ''))
                .filter(Boolean)
                .slice(0, 3)
            : [];
          return { title, tags };
        }
        return null;
      })
      .filter(Boolean)
      .slice(-10);
  };

  return {
    liked: normalizeList(feedback.liked),
    disliked: normalizeList(feedback.disliked),
  };
}

function normalizeTasteItems(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      if (typeof item === 'string') {
        const title = item.trim().slice(0, 80);
        return title ? { title, tags: [] } : null;
      }
      if (item && typeof item === 'object') {
        const title = String(item.title || '').trim().slice(0, 80);
        if (!title) return null;
        const tags = Array.isArray(item.tags)
          ? item.tags
              .map((t) => (typeof t === 'string' ? t.trim() : ''))
              .filter(Boolean)
              .slice(0, 3)
          : [];
        const category = typeof item.category === 'string' ? item.category : undefined;
        return { title, tags, category };
      }
      return null;
    })
    .filter(Boolean)
    .slice(0, 30);
}

async function generateWithSchema({ system, user, schema, repairBuilder }, deps = {}) {
  const genText = deps.generateText || generateText;

  let rawText = await genText({ system, user });
  let parsed = null;
  let firstParseError = 'Could not parse JSON.';
  try {
    parsed = extractJson(rawText);
  } catch (parseErr) {
    firstParseError = parseErr.message;
  }

  let result = parsed
    ? schema.safeParse(parsed)
    : { success: false, error: { message: firstParseError } };

  if (result.success) {
    return result.data;
  }

  const zodError = result.error?.issues
    ? JSON.stringify(result.error.issues.slice(0, 8), null, 2)
    : result.error?.message || 'Schema validation failed.';

  const repairUser = repairBuilder({
    invalidText: String(rawText || '').slice(0, 6000),
    zodError,
  });

  rawText = await genText({ system, user: repairUser });
  let repairedParsed = null;
  let repairParseError = null;
  try {
    repairedParsed = extractJson(rawText);
  } catch (parseErr) {
    repairParseError = parseErr;
  }

  result = repairedParsed
    ? schema.safeParse(repairedParsed)
    : { success: false, error: { message: repairParseError?.message || 'Could not parse JSON.' } };

  if (!result.success) {
    const err = new Error('Could not produce a valid response. Please try again.');
    err.status = 502;
    err.code = 'validation_failed';
    err.retryable = true;
    throw err;
  }

  return result.data;
}

function applyRecipeCosts(recommendations, { rag = false } = {}) {
  return (recommendations || []).map((rec) => {
    if (!rag) return rec;
    const cost = computeRecipeCost(rec.ingredients, { servings: rec.servings || 4 });
    return {
      ...rec,
      estimatedCostRs: cost.estimatedCostRs,
      perServingRs: cost.perServingRs,
      pricedCount: cost.pricedCount,
      missingCount: cost.missingCount,
      missingNames: cost.missingNames,
      costLabel: cost.costLabel,
      estimatedCost: cost.costLabel,
    };
  });
}

export async function generateValidatedRecommendations(
  { category, preferences, freeText, feedback, requestId = null },
  deps = {}
) {
  if (category !== 'recipes') {
    const schema = schemaForCategory(category);
    const system = buildSystemPrompt(category);
    const user = buildUserPrompt({ category, preferences, freeText, feedback });
    return {
      ...(await generateWithSchema(
        {
          system,
          user,
          schema,
          repairBuilder: ({ invalidText, zodError }) =>
            buildRepairPrompt({ category, invalidText, zodError, rag: false }),
        },
        deps
      )),
      retrievalFallback: false,
      retrievalCount: 0,
      retrievalFallbackReason: null,
    };
  }

  // Recipes: try RAG first; ANY retrieval error logs a scrubbed reason and falls back cleanly.
  const retrieve = deps.retrieveRecipes || retrieveRecipes;
  let retrieval = { hits: [], retrievalFallback: true, reason: 'no_hits' };

  try {
    retrieval = await retrieve({ preferences, freeText, feedback }, deps);
  } catch (error) {
    const reason = normalizeFallbackReason(error?.code, true);
    const safeMessage = scrubKey(error?.detail || error?.message || 'Retrieval failed');
    console.warn(
      JSON.stringify({
        event: 'rag_fallback',
        requestId,
        errorCode: error?.code || 'unknown',
        reason,
        message: safeMessage,
      })
    );
    retrieval = {
      hits: [],
      retrievalFallback: true,
      reason,
    };
  }

  let fallbackReason = normalizeFallbackReason(retrieval.reason, false);

  if (!retrieval.retrievalFallback && Array.isArray(retrieval.hits) && retrieval.hits.length > 0) {
    const schema = schemaForCategory('recipes', { rag: true });
    const system = buildRecipesRagSystemPrompt();
    const user = buildRecipesRagUserPrompt({
      preferences,
      freeText,
      feedback,
      contextRecipes: retrieval.hits,
    });
    let data = await generateWithSchema(
      {
        system,
        user,
        schema,
        repairBuilder: ({ invalidText, zodError }) =>
          buildRepairPrompt({ category: 'recipes', invalidText, zodError, rag: true }),
      },
      deps
    );

    const byId = new Map(retrieval.hits.map((h) => [h.id, h]));
    const allowedIds = [...byId.keys()];
    let badIds = data.recommendations
      .map((r) => r.sourceRecipeId)
      .filter((id) => !byId.has(id));

    // Reject/repair outputs with an unknown sourceRecipeId.
    if (badIds.length > 0) {
      const genText = deps.generateText || generateText;
      try {
        const repairedRaw = await genText({
          system,
          user: buildSourceIdRepairPrompt({
            invalidText: JSON.stringify(data).slice(0, 6000),
            allowedIds,
            badIds,
          }),
        });
        const repairedParsed = schema.safeParse(extractJson(repairedRaw));
        if (repairedParsed.success) {
          data = repairedParsed.data;
          badIds = data.recommendations
            .map((r) => r.sourceRecipeId)
            .filter((id) => !byId.has(id));
        }
      } catch {
        // Keep data; invalid sourceRecipeIds will be dropped below.
      }
    }

    const validIdRecs = data.recommendations.filter((rec) => byId.has(rec.sourceRecipeId));
    const safeRecs = validIdRecs.filter((rec) => {
      const check = recipeViolatesDietaryRules(rec.ingredients, preferences);
      if (check.violated) {
        console.warn(
          JSON.stringify({
            event: 'rag_diet_postcheck_drop',
            requestId,
            title: rec.title,
            reason: check.reason,
          })
        );
        return false;
      }
      return true;
    });

    if (safeRecs.length > 0) {
      // Attach basedOn & source from corpus; always compute cost in code.
      const recommendations = applyRecipeCosts(
        safeRecs.map((rec) => {
          const source = byId.get(rec.sourceRecipeId);
          return {
            ...rec,
            basedOn: source?.recipe_name || rec.basedOn || rec.title,
            sourceRecipeId: rec.sourceRecipeId,
            source: source?.source || null,
            servings: source?.servings || null,
          };
        }),
        { rag: true }
      );

      return {
        recommendations,
        retrievalFallback: false,
        retrievalCount: retrieval.hits.length,
        retrievalTier: retrieval.tier || null,
        retrievalFallbackReason: null,
      };
    }

    console.warn(
      JSON.stringify({
        event: 'rag_postcheck_fallback',
        requestId,
        badIdCount: badIds.length,
        validIdCount: validIdRecs.length,
      })
    );
    fallbackReason = 'no_hits';
  }

  const schema = schemaForCategory('recipes', { rag: false });
  const system = buildSystemPrompt('recipes');
  const user = buildUserPrompt({
    category: 'recipes',
    preferences,
    freeText,
    feedback,
  });
  const data = await generateWithSchema(
    {
      system,
      user,
      schema,
      repairBuilder: ({ invalidText, zodError }) =>
        buildRepairPrompt({ category: 'recipes', invalidText, zodError, rag: false }),
    },
    deps
  );

  const safeFallbackRecs = data.recommendations.filter((rec) => {
    const check = recipeViolatesDietaryRules(rec.ingredients, preferences);
    if (check.violated) {
      console.warn(
        JSON.stringify({
          event: 'fallback_diet_postcheck_drop',
          requestId,
          title: rec.title,
          reason: check.reason,
        })
      );
      return false;
    }
    return true;
  });

  return {
    ...data,
    recommendations: safeFallbackRecs.length > 0 ? safeFallbackRecs : data.recommendations,
    retrievalFallback: true,
    retrievalFallbackReason: fallbackReason,
    retrievalCount: 0,
    retrievalTier: retrieval.tier || null,
  };
}

async function generateTasteProfile({ liked, disliked, saved }, deps = {}) {
  const system = buildTasteProfileSystemPrompt();
  const user = buildTasteProfileUserPrompt({ liked, disliked, saved });

  return generateWithSchema(
    {
      system,
      user,
      schema: tasteProfileSchema,
      repairBuilder: ({ invalidText, zodError }) =>
        buildTasteProfileRepairPrompt({ invalidText, zodError }),
    },
    deps
  );
}

function sendError(res, error, fallbackMessage, requestId = null) {
  const safeDetail = scrubKey(error?.detail || error?.message || error?.code || 'Unknown error');
  console.error(
    JSON.stringify({
      event: 'api_error',
      requestId,
      status: error?.status || 500,
      code: error?.code || null,
      message: safeDetail,
    })
  );
  const status = error?.status && Number.isInteger(error.status) ? error.status : 500;
  const isRetryable = error?.retryable !== undefined
    ? Boolean(error.retryable)
    : status >= 500 || status === 429;
  const message =
    error?.code === 'missing_key' ||
    error?.code === 'validation_failed' ||
    error?.code === 'index_missing' ||
    error?.code === 'index_model_mismatch' ||
    error?.retryable
      ? scrubKey(error.message)
      : fallbackMessage;
  return res.status(status >= 400 ? status : 500).json({
    error: message,
    retryable: isRetryable,
    ...(requestId ? { requestId } : {}),
  });
}

export function createApp(deps = {}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/recommend', async (req, res) => {
    const startedAt = Date.now();
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const { category, preferences, freeText, feedback } = req.body || {};

    try {
      if (!VALID_CATEGORIES.includes(category)) {
        return res.status(400).json({
          error: 'Invalid category. Use recipes, fashion, or travel.',
          requestId,
        });
      }

      if (preferences !== undefined && (typeof preferences !== 'object' || preferences === null || Array.isArray(preferences))) {
        return res.status(400).json({ error: 'preferences must be an object.', requestId });
      }

      if (freeText !== undefined && freeText !== null && typeof freeText !== 'string') {
        return res.status(400).json({ error: 'freeText must be a string.', requestId });
      }

      if (feedback !== undefined && feedback !== null && (typeof feedback !== 'object' || Array.isArray(feedback))) {
        return res.status(400).json({ error: 'feedback must be an object with liked and disliked arrays.', requestId });
      }

      const data = await generateValidatedRecommendations(
        {
          category,
          preferences: preferences || {},
          freeText: freeText || '',
          feedback: normalizeFeedbackPayload(feedback),
          requestId,
        },
        deps
      );

      console.log(
        JSON.stringify({
          event: 'recommend',
          requestId,
          category,
          status: 200,
          retrievalHits: data.retrievalCount ?? 0,
          retrievalFallback: Boolean(data.retrievalFallback),
          fallbackReason: data.retrievalFallbackReason ?? null,
          latencyMs: Date.now() - startedAt,
        })
      );

      return res.json(data);
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: 'recommend',
          requestId,
          category: category || null,
          status: error?.status || 500,
          retrievalHits: 0,
          retrievalFallback: null,
          fallbackReason: null,
          latencyMs: Date.now() - startedAt,
          errorCode: error?.code || null,
        })
      );
      return sendError(
        res,
        error,
        'Recommendation generation failed. Please try again.',
        requestId
      );
    }
  });

  app.post('/api/taste-profile', async (req, res) => {
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    try {
      const { liked, disliked, saved } = req.body || {};

      const payload = {
        liked: normalizeTasteItems(liked),
        disliked: normalizeTasteItems(disliked),
        saved: normalizeTasteItems(saved),
      };

      if (payload.liked.length + payload.disliked.length + payload.saved.length === 0) {
        return res.status(400).json({
          error: 'Need at least some liked, disliked, or saved items to build a taste profile.',
          requestId,
        });
      }

      const data = await generateTasteProfile(payload, deps);
      return res.json(data);
    } catch (error) {
      return sendError(
        res,
        error,
        'Taste profile generation failed. Please try again.',
        requestId
      );
    }
  });

  // Clean JSON error for malformed request JSON bodies or unhandled middleware errors.
  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    return sendError(res, err, 'Internal server error. Please try again.');
  });

  return app;
}

export const app = createApp();

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    const entry = fs.realpathSync(path.resolve(process.argv[1]));
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return entry.toLowerCase() === self.toLowerCase();
  } catch {
    return false;
  }
}

if (isMainModule()) {
  app.listen(PORT, () => {
    console.log(`AI recommender server listening on http://localhost:${PORT}`);
  });
}
