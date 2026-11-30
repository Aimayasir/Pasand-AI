import 'dotenv/config';
import express from 'express';
import { generateText } from './llm.js';
import {
  buildSystemPrompt,
  buildUserPrompt,
  buildRepairPrompt,
  buildRecipesRagSystemPrompt,
  buildRecipesRagUserPrompt,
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
import { computeRecipeCost } from './rag/cost.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(express.json({ limit: '1mb' }));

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

async function generateWithSchema({ system, user, schema, repairBuilder }) {
  let rawText = await generateText({ system, user });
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
    invalidText: rawText.slice(0, 6000),
    zodError,
  });

  rawText = await generateText({ system, user: repairUser });
  parsed = extractJson(rawText);
  result = schema.safeParse(parsed);

  if (!result.success) {
    const err = new Error('Could not produce a valid response. Please try again.');
    err.status = 502;
    err.code = 'validation_failed';
    throw err;
  }

  return result.data;
}

function applyRecipeCosts(recommendations, { rag = false } = {}) {
  return (recommendations || []).map((rec) => {
    if (!rag) return rec;
    const cost = computeRecipeCost(rec.ingredients);
    return {
      ...rec,
      estimatedCostRs: cost.estimatedCostRs,
      costLabel: cost.costLabel,
      estimatedCost: cost.costLabel,
    };
  });
}

async function generateValidatedRecommendations({ category, preferences, freeText, feedback }) {
  if (category !== 'recipes') {
    const schema = schemaForCategory(category);
    const system = buildSystemPrompt(category);
    const user = buildUserPrompt({ category, preferences, freeText, feedback });
    return {
      ...(await generateWithSchema({
        system,
        user,
        schema,
        repairBuilder: ({ invalidText, zodError }) =>
          buildRepairPrompt({ category, invalidText, zodError, rag: false }),
      })),
      retrievalFallback: false,
    };
  }

  // Recipes: try RAG first; fall back to plain LLM if nothing relevant.
  let retrieval = { hits: [], retrievalFallback: true, reason: 'skipped' };
  try {
    retrieval = await retrieveRecipes({ preferences, freeText, feedback });
  } catch (error) {
    if (error.code === 'index_missing' || error.code === 'index_model_mismatch') {
      console.warn('[rag]', error.message);
      retrieval = {
        hits: [],
        retrievalFallback: true,
        reason: error.code,
      };
      // Model mismatch should surface clearly rather than silently inventing recipes.
      if (error.code === 'index_model_mismatch') {
        throw error;
      }
    } else {
      throw error;
    }
  }

  if (!retrieval.retrievalFallback && retrieval.hits.length > 0) {
    const schema = schemaForCategory('recipes', { rag: true });
    const system = buildRecipesRagSystemPrompt();
    const user = buildRecipesRagUserPrompt({
      preferences,
      freeText,
      feedback,
      contextRecipes: retrieval.hits,
    });
    const data = await generateWithSchema({
      system,
      user,
      schema,
      repairBuilder: ({ invalidText, zodError }) =>
        buildRepairPrompt({ category: 'recipes', invalidText, zodError, rag: true }),
    });

    // Attach basedOn from corpus when model omits it; always compute cost in code.
    const byId = new Map(retrieval.hits.map((h) => [h.id, h]));
    const recommendations = applyRecipeCosts(
      data.recommendations.map((rec) => {
        const source = byId.get(rec.sourceRecipeId);
        return {
          ...rec,
          basedOn: rec.basedOn || source?.recipe_name || rec.title,
          sourceRecipeId: rec.sourceRecipeId,
        };
      }),
      { rag: true }
    );

    return {
      recommendations,
      retrievalFallback: false,
      retrievalCount: retrieval.hits.length,
    };
  }

  const schema = schemaForCategory('recipes', { rag: false });
  const system = buildSystemPrompt('recipes');
  const user = buildUserPrompt({
    category: 'recipes',
    preferences,
    freeText,
    feedback,
  });
  const data = await generateWithSchema({
    system,
    user,
    schema,
    repairBuilder: ({ invalidText, zodError }) =>
      buildRepairPrompt({ category: 'recipes', invalidText, zodError, rag: false }),
  });

  return {
    ...data,
    retrievalFallback: true,
    retrievalFallbackReason: retrieval.reason || 'no_hits',
  };
}

async function generateTasteProfile({ liked, disliked, saved }) {
  const system = buildTasteProfileSystemPrompt();
  const user = buildTasteProfileUserPrompt({ liked, disliked, saved });

  return generateWithSchema({
    system,
    user,
    schema: tasteProfileSchema,
    repairBuilder: ({ invalidText, zodError }) =>
      buildTasteProfileRepairPrompt({ invalidText, zodError }),
  });
}

function sendError(res, error, fallbackMessage) {
  console.error('[api]', error?.detail || error?.code || error?.message || error);
  const status = error?.status && Number.isInteger(error.status) ? error.status : 500;
  const message =
    error?.code === 'missing_key' ||
    error?.code === 'validation_failed' ||
    error?.code === 'index_missing' ||
    error?.code === 'index_model_mismatch' ||
    error?.retryable
      ? error.message
      : fallbackMessage;
  return res.status(status >= 400 ? status : 500).json({ error: message });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/recommend', async (req, res) => {
  try {
    const { category, preferences, freeText, feedback } = req.body || {};

    if (!VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({
        error: 'Invalid category. Use recipes, fashion, or travel.',
      });
    }

    if (preferences !== undefined && (typeof preferences !== 'object' || preferences === null || Array.isArray(preferences))) {
      return res.status(400).json({ error: 'preferences must be an object.' });
    }

    if (freeText !== undefined && freeText !== null && typeof freeText !== 'string') {
      return res.status(400).json({ error: 'freeText must be a string.' });
    }

    if (feedback !== undefined && feedback !== null && (typeof feedback !== 'object' || Array.isArray(feedback))) {
      return res.status(400).json({ error: 'feedback must be an object with liked and disliked arrays.' });
    }

    const data = await generateValidatedRecommendations({
      category,
      preferences: preferences || {},
      freeText: freeText || '',
      feedback: normalizeFeedbackPayload(feedback),
    });

    return res.json(data);
  } catch (error) {
    return sendError(res, error, 'Recommendation generation failed. Please try again.');
  }
});

app.post('/api/taste-profile', async (req, res) => {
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
      });
    }

    const data = await generateTasteProfile(payload);
    return res.json(data);
  } catch (error) {
    return sendError(res, error, 'Taste profile generation failed. Please try again.');
  }
});

app.listen(PORT, () => {
  console.log(`AI recommender server listening on http://localhost:${PORT}`);
});
