import './rag/env.js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { getDb as defaultGetDb } from './config/db.js';
import { getPublicAppConfig } from './config/features.js';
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
  buildTravelRagSystemPrompt,
  buildTravelRagUserPrompt,
  buildFashionRagSystemPrompt,
  buildFashionRagUserPrompt,
} from './prompt.js';
import {
  schemaForCategory,
  tasteProfileSchema,
  VALID_CATEGORIES,
} from './schemas.js';
import { isCuisineOutOfDataset, retrieveRecipes } from './rag/recipes.js';
import { attachVerifiedRecipeImages } from './rag/recipeImages.js';
import { attachVerifiedRecipeVideos } from './rag/recipeVideos.js';
import {
  attachVerifiedFashionPhotos,
  buildFashionCardFromCatalogItem,
  normalizeFashionGender,
  retrieveFashionCandidates,
} from './rag/fashion.js';
import {
  allowUnverifiedBrandLinks,
  attachVerifiedBrandLinks,
  loadFashionBrands,
} from './services/fashionBrandService.js';
import { attachVerifiedAgencies } from './services/travelAgencyService.js';
import { createTravelRouter } from './routes/travelRoutes.js';
import { recordOutboundClick } from './services/groceryService.js';
import {
  attachVerifiedTravelPhotos,
  loadTravelDestinations,
  retrieveTravelDestinations,
} from './rag/travel.js';
import { recipeViolatesDietaryRules } from './rag/diet.js';
import { computeRecipeCost } from './rag/cost.js';
import { createRequireAuth } from './middleware/auth.js';
import { requireCsrf } from './middleware/csrf.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { sanitizeBodyMiddleware } from './middleware/sanitize.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createProfileRouter } from './routes/profileRoutes.js';
import { createDashboardRouter } from './routes/dashboardRoutes.js';
import { createRecipesRouter } from './routes/recipesRoutes.js';
import { createFavoritesRouter } from './routes/favoritesRoutes.js';
import { createHistoryRouter } from './routes/historyRoutes.js';
import { createShoppingListRouter } from './routes/shoppingListRoutes.js';
import { createFeedbackRouter } from './routes/feedbackRoutes.js';
import { createChatRouter } from './routes/chatRoutes.js';
import { createPlannerRouter } from './routes/plannerRoutes.js';
import { createBillingRouter } from './routes/billingRoutes.js';
import { createB2bRouter } from './routes/b2bRoutes.js';
import { createV1Router } from './routes/v1Routes.js';
import { createWidgetRouter } from './routes/widgetRoutes.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createDocsRouter } from './routes/docsRoutes.js';
import {
  createShareRouter,
  getActiveSharedItem,
  renderPublicShareHtml,
} from './routes/shareRoutes.js';
import { createReferralRouter } from './routes/referralRoutes.js';
import { tryQualifyAndRewardReferral } from './services/referralService.js';
import { createApiKeyAuthMiddleware } from './middleware/apiKeyAuth.js';
import { recordFairUseMinuteHit, requireAiQuota } from './middleware/usageLimits.js';
import { getDailyPeriodKey, incrementUsageCounter } from './models/subscriptionModel.js';
import { getPreferencesByUserId } from './models/preferencesModel.js';
import { listAllRecipesFromDb } from './models/recipeModel.js';
import { addHistoryEntry } from './models/historyModel.js';
import { listAllFeedbackForUser, listFeedbackByCategory } from './models/feedbackModel.js';
import { getSavedRecommendationsForTaste } from './models/tasteHelper.js';
import {
  buildLocalRecipeFallback,
  selectTopScoredRecipes,
} from './services/recipeScorer.js';
import { FALLBACK_FASHION, FALLBACK_TRAVEL } from './services/fallbackData.js';
import { buildGeminiResponseSchema } from './services/geminiSchemas.js';

const PORT = Number(process.env.PORT) || 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const RECOMMEND_CACHE_TTL_MS = 5 * 60 * 1000;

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

function mergeFeedback(dbFeedback = { liked: [], disliked: [] }, bodyFeedback = { liked: [], disliked: [] }) {
  const mergeLists = (a, b) => {
    const map = new Map();
    for (const item of [...(a || []), ...(b || [])]) {
      if (!item?.title) continue;
      map.set(item.title.toLowerCase(), item);
    }
    return [...map.values()].slice(-10);
  };
  return {
    liked: mergeLists(dbFeedback.liked, bodyFeedback.liked),
    disliked: mergeLists(dbFeedback.disliked, bodyFeedback.disliked),
  };
}

function mergeUserPreferences(category, savedPrefs, reqPrefs = {}) {
  if (!savedPrefs) return reqPrefs || {};
  if (category === 'recipes') {
    return {
      diet: savedPrefs.food?.diet,
      spiceLevel: savedPrefs.food?.spiceLevel,
      allergies: savedPrefs.food?.allergies,
      cookingTime: savedPrefs.food?.cookingTime,
      ...reqPrefs,
    };
  }
  if (category === 'fashion') {
    return {
      style: savedPrefs.fashion?.style,
      colors: savedPrefs.fashion?.colors,
      size: savedPrefs.fashion?.size,
      budget: savedPrefs.fashion?.budget,
      ...reqPrefs,
    };
  }
  if (category === 'travel') {
    return {
      budget: savedPrefs.travel?.budget,
      days: savedPrefs.travel?.days,
      interests: Array.isArray(savedPrefs.travel?.interests)
        ? savedPrefs.travel.interests.join(', ')
        : savedPrefs.travel?.interests,
      ...reqPrefs,
    };
  }
  return reqPrefs || {};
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

const GEMINI_CIRCUIT_COOLDOWN_MS = 60_000;
let geminiCircuitOpenUntil = 0;

export function resetGeminiCircuitBreakerForTests() {
  geminiCircuitOpenUntil = 0;
}

export function isGeminiCircuitOpen() {
  return Date.now() < geminiCircuitOpenUntil;
}

function isQuota429Error(err) {
  if (!err) return false;
  if (err.status === 429 || err.code === 429) return true;
  const msg = String(err.message || '');
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

async function callGenTextWithBreaker(genText, params) {
  if (isGeminiCircuitOpen()) {
    const err = new Error('AI quota temporarily busy (circuit breaker active).');
    err.status = 429;
    err.code = 'gemini_circuit_open';
    throw err;
  }
  try {
    return await genText(params);
  } catch (err) {
    if (isQuota429Error(err)) {
      geminiCircuitOpenUntil = Date.now() + GEMINI_CIRCUIT_COOLDOWN_MS;
    }
    throw err;
  }
}

async function generateWithSchema({ system, user, schema, responseSchema, repairBuilder }, deps = {}) {
  const genText = deps.generateText || generateText;

  let rawText = await callGenTextWithBreaker(genText, { system, user, responseSchema });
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

  rawText = await callGenTextWithBreaker(genText, { system, user: repairUser, responseSchema });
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
  const withCosts = (recommendations || []).map((rec) => {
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
  return attachVerifiedRecipeVideos(attachVerifiedRecipeImages(withCosts));
}

export async function generateValidatedRecommendations(
  { category, preferences, freeText, feedback, requestId = null, dbRecipes = null },
  deps = {}
) {
  if (category === 'travel') {
    const destinations = deps.travelDestinations || loadTravelDestinations();
    const retrieveTravelFn = deps.retrieveTravelDestinations || retrieveTravelDestinations;
    const retrieval = retrieveTravelFn({ preferences, freeText, feedback, limit: 8 }, destinations);

    if (!retrieval.retrievalFallback && retrieval.hits.length > 0) {
      const schema = schemaForCategory('travel', { rag: true });
      const responseSchema = buildGeminiResponseSchema('travel', { rag: true });
      const system = buildTravelRagSystemPrompt();
      const user = buildTravelRagUserPrompt({
        preferences,
        freeText,
        feedback,
        contextDestinations: retrieval.hits,
      });

      try {
        const data = await generateWithSchema(
          {
            system,
            user,
            schema,
            responseSchema,
            repairBuilder: ({ invalidText, zodError }) =>
              buildRepairPrompt({ category: 'travel', invalidText, zodError, rag: false }),
          },
          deps
        );
        const hydrated = attachVerifiedTravelPhotos(data.recommendations, destinations, {
          allowGenericFallback: false,
        });
        if (hydrated.length > 0) {
          return {
            recommendations: attachVerifiedAgencies(hydrated, preferences, {
              agencies: deps.travelAgencies,
              includeExamples: deps.includeExampleAgencies,
            }),
            retrievalFallback: false,
            retrievalCount: retrieval.hits.length,
            retrievalFallbackReason: null,
            fallbackFromLocal: false,
            llmErrorWarning: null,
          };
        }
      } catch (llmError) {
        if (deps.throwOnLlmError) throw llmError;
        // Deterministic local destination fallback with verified photos
        const localCards = attachVerifiedTravelPhotos(
          retrieval.hits.slice(0, 3).map((d) => ({
            destinationId: d.id,
            title: `${d.name} Explorer`,
            destination: `${d.name}, ${d.province}`,
            highlights: [`Explore ${d.city}`, `Best visited in ${d.bestSeason}`, `Category: ${d.category}`],
            days: [
              { day: '1', plan: `Arrive in ${d.city} and explore key landmarks of ${d.name}.` },
              { day: '2', plan: `Enjoy local culture, cuisine, and scenic viewpoints around ${d.name}.` },
            ],
            estimatedCostRs: d.budgetLevel === 'luxury' ? 65000 : d.budgetLevel === 'moderate' ? 35000 : 18000,
            bestSeason: d.bestSeason,
            whyRecommended: `Matched ${d.name} (${d.category}) from our verified Pakistani travel dataset.`,
          })),
          destinations,
          { allowGenericFallback: false }
        );
        return {
          recommendations: attachVerifiedAgencies(localCards, preferences, {
            agencies: deps.travelAgencies,
            includeExamples: deps.includeExampleAgencies,
          }),
          retrievalFallback: true,
          retrievalCount: localCards.length,
          retrievalFallbackReason: 'llm_fallback',
          fallbackFromLocal: true,
          llmErrorWarning: scrubKey(llmError?.message || 'Showing verified Pakistani destinations.'),
        };
      }
    }

    // Out-of-dataset / no-match fallback: clearly labeled "no verified photo"
    const schema = schemaForCategory('travel', { rag: false });
    const responseSchema = buildGeminiResponseSchema('travel', { rag: false });
    const system = buildSystemPrompt('travel');
    const user = buildUserPrompt({ category: 'travel', preferences, freeText, feedback });
    const data = await generateWithSchema(
      {
        system,
        user,
        schema,
        responseSchema,
        repairBuilder: ({ invalidText, zodError }) =>
          buildRepairPrompt({ category: 'travel', invalidText, zodError, rag: false }),
      },
      deps
    );
    const hydrated = attachVerifiedTravelPhotos(data.recommendations, destinations, {
      allowGenericFallback: true,
    });
    return {
      recommendations: hydrated,
      retrievalFallback: true,
      retrievalCount: 0,
      retrievalFallbackReason: retrieval.reason || 'no_hits',
      fallbackFromLocal: false,
      llmErrorWarning: 'No exact match in our verified Pakistan photo dataset; showing generic ideas (no verified photo).',
    };
  }

  if (category === 'fashion') {
    const retrieveFashionFn = deps.retrieveFashionCandidates || retrieveFashionCandidates;
    const fashionGender = normalizeFashionGender(
      preferences?.fashionGender || preferences?.gender || preferences?.audience || 'both'
    );
    const normalizedPrefs = { ...(preferences || {}), fashionGender };
    const candidates = retrieveFashionFn(normalizedPrefs, freeText, 10);
    const schema = schemaForCategory('fashion', { rag: true });
    const responseSchema = buildGeminiResponseSchema('fashion', { rag: true });
    const system = buildFashionRagSystemPrompt(fashionGender);
    const user = buildFashionRagUserPrompt({
      preferences: normalizedPrefs,
      freeText,
      feedback,
      contextItems: candidates,
    });

    try {
      const data = await generateWithSchema(
        {
          system,
          user,
          schema,
          responseSchema,
          repairBuilder: ({ invalidText, zodError }) =>
            buildRepairPrompt({ category: 'fashion', invalidText, zodError, rag: true }),
        },
        deps
      );
      let hydrated = attachVerifiedFashionPhotos(data.recommendations, fashionGender);
      // Repair/fill if any mismatched-gender outfit was dropped
      if (hydrated.length < 3 && candidates.length > 0) {
        const usedIds = new Set(hydrated.flatMap((r) => r.catalogItemIds || []));
        for (const item of candidates) {
          if (hydrated.length >= 3) break;
          if (usedIds.has(item.id)) continue;
          const repaired = attachVerifiedFashionPhotos([buildFashionCardFromCatalogItem(item)], fashionGender);
          if (repaired.length > 0) {
            hydrated.push(repaired[0]);
            usedIds.add(item.id);
          }
        }
      }
      return {
        recommendations: attachVerifiedBrandLinks(hydrated, normalizedPrefs),
        retrievalFallback: false,
        retrievalCount: candidates.length,
        retrievalFallbackReason: null,
        fallbackFromLocal: false,
        llmErrorWarning: null,
      };
    } catch (llmError) {
      const fallbackRecs = candidates.slice(0, 3).map(buildFashionCardFromCatalogItem);
      const hydratedFallback = attachVerifiedFashionPhotos(fallbackRecs, fashionGender);
      return {
        recommendations: attachVerifiedBrandLinks(hydratedFallback, normalizedPrefs),
        retrievalFallback: false,
        retrievalCount: candidates.length,
        retrievalFallbackReason: null,
        fallbackFromLocal: true,
        llmErrorWarning: `AI model unavailable (${llmError.message}); showing curated Pakistani fashion catalog matches.`,
      };
    }
  }

  if (category !== 'recipes') {
    const schema = schemaForCategory(category);
    const responseSchema = buildGeminiResponseSchema(category, { rag: false });
    const system = buildSystemPrompt(category);
    const user = buildUserPrompt({ category, preferences, freeText, feedback });

    try {
      const data = await generateWithSchema(
        {
          system,
          user,
          schema,
          responseSchema,
          repairBuilder: ({ invalidText, zodError }) =>
            buildRepairPrompt({ category, invalidText, zodError, rag: false }),
        },
        deps
      );
      return {
        ...data,
        retrievalFallback: false,
        retrievalCount: 0,
        retrievalFallbackReason: null,
        fallbackFromLocal: false,
        llmErrorWarning: null,
      };
    } catch (llmError) {
      if (deps.throwOnLlmError) throw llmError;
      const safeMsg = scrubKey(llmError?.message || 'Gemini is temporarily unavailable.');
      console.warn(
        JSON.stringify({ event: 'llm_local_fallback', requestId, category, message: safeMsg })
      );
      const localCards = category === 'fashion' ? FALLBACK_FASHION : FALLBACK_TRAVEL;
      return {
        recommendations: localCards,
        retrievalFallback: true,
        retrievalCount: 0,
        retrievalFallbackReason: 'llm_unavailable',
        fallbackFromLocal: true,
        llmErrorWarning: `${safeMsg} Showing curated local suggestions.`,
      };
    }
  }

  // Recipes: try vector/hybrid RAG first, then deterministic SQLite top-10 scorer if embedding fails.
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

  // If vector/index retrieval failed (not cuisine/diet impossible) and SQLite recipes are available,
  // score top-10 locally so Gemini stays grounded in the Pakistani recipe dataset!
  if (
    retrieval.retrievalFallback &&
    Array.isArray(dbRecipes) &&
    dbRecipes.length > 0 &&
    !isCuisineOutOfDataset(preferences?.cuisine) &&
    ['index_missing', 'index_model_mismatch', 'index_stale', 'embed_failed'].includes(retrieval.reason)
  ) {
    const scoredTop10 = selectTopScoredRecipes(dbRecipes, {
      preferences,
      feedback,
      freeText,
      limit: 10,
    });
    if (scoredTop10.length > 0) {
      retrieval = {
        hits: scoredTop10,
        retrievalFallback: false,
        reason: null,
        tier: 'sqlite_scorer_top10',
      };
    }
  }

  let fallbackReason = normalizeFallbackReason(retrieval.reason, false);

  if (!retrieval.retrievalFallback && Array.isArray(retrieval.hits) && retrieval.hits.length > 0) {
    const top10 = retrieval.hits.slice(0, 10);
    const schema = schemaForCategory('recipes', { rag: true });
    const responseSchema = buildGeminiResponseSchema('recipes', { rag: true });
    const system = buildRecipesRagSystemPrompt();
    const user = buildRecipesRagUserPrompt({
      preferences,
      freeText,
      feedback,
      contextRecipes: top10,
    });

    try {
      let data = await generateWithSchema(
        {
          system,
          user,
          schema,
          responseSchema,
          repairBuilder: ({ invalidText, zodError }) =>
            buildRepairPrompt({ category: 'recipes', invalidText, zodError, rag: true }),
        },
        deps
      );

      const byId = new Map(top10.map((h) => [h.id, h]));
      const allowedIds = [...byId.keys()];
      let badIds = data.recommendations
        .map((r) => r.sourceRecipeId)
        .filter((id) => !byId.has(id));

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
            responseSchema,
          });
          const repairedParsed = schema.safeParse(extractJson(repairedRaw));
          if (repairedParsed.success) {
            data = repairedParsed.data;
            badIds = data.recommendations
              .map((r) => r.sourceRecipeId)
              .filter((id) => !byId.has(id));
          }
        } catch {
          // Invalid IDs will be dropped below.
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
        const recommendations = applyRecipeCosts(
          safeRecs.map((rec) => {
            const source = byId.get(rec.sourceRecipeId);
            return {
              ...rec,
              basedOn: source?.recipe_name || rec.basedOn || rec.title,
              sourceRecipeId: rec.sourceRecipeId,
              source: source?.source || null,
              servings: source?.servings || 4,
            };
          }),
          { rag: true }
        );

        return {
          recommendations,
          retrievalFallback: false,
          retrievalCount: top10.length,
          retrievalTier: retrieval.tier || null,
          retrievalFallbackReason: null,
          fallbackFromLocal: false,
          llmErrorWarning: null,
        };
      }

      fallbackReason = 'no_hits';
    } catch (llmError) {
      if (deps.throwOnLlmError) throw llmError;
      const safeMsg = scrubKey(llmError?.message || 'Gemini is temporarily unavailable.');
      console.warn(
        JSON.stringify({ event: 'rag_llm_local_fallback', requestId, message: safeMsg })
      );
      const localCards = buildLocalRecipeFallback(top10, {
        preferences,
        feedback,
        freeText,
        count: 3,
      });
      return {
        recommendations: localCards,
        retrievalFallback: false,
        retrievalCount: top10.length,
        retrievalTier: 'local_dataset_fallback',
        retrievalFallbackReason: null,
        fallbackFromLocal: true,
        llmErrorWarning: `${safeMsg} Showing top matching recipes from our dataset.`,
      };
    }
  }

  // Plain LLM fallback (e.g. cuisine_out_of_dataset, hard_filter_empty, low_similarity)
  const schema = schemaForCategory('recipes', { rag: false });
  const responseSchema = buildGeminiResponseSchema('recipes', { rag: false });
  const system = buildSystemPrompt('recipes');
  const user = buildUserPrompt({
    category: 'recipes',
    preferences,
    freeText,
    feedback,
  });

  try {
    const data = await generateWithSchema(
      {
        system,
        user,
        schema,
        responseSchema,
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
      fallbackFromLocal: false,
      llmErrorWarning: null,
    };
  } catch (llmError) {
    if (deps.throwOnLlmError) throw llmError;
    const safeMsg = scrubKey(llmError?.message || 'Gemini is temporarily unavailable.');
    if (Array.isArray(dbRecipes) && dbRecipes.length > 0) {
      const localCards = buildLocalRecipeFallback(dbRecipes, {
        preferences,
        feedback,
        freeText,
        count: 3,
      });
      if (localCards.length > 0) {
        return {
          recommendations: localCards,
          retrievalFallback: true,
          retrievalFallbackReason: fallbackReason,
          retrievalCount: localCards.length,
          retrievalTier: 'local_dataset_fallback',
          fallbackFromLocal: true,
          llmErrorWarning: `${safeMsg} Showing closest matches from our local dataset.`,
        };
      }
    }
    throw llmError;
  }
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
  const getDb = deps.getDb || defaultGetDb;
  const requireAuth = createRequireAuth(getDb);
  const recommendCache = new Map();

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: deps.authRateMax || 30,
    message: 'Too many authentication attempts. Please wait a minute and try again.',
  });

  const recommendRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: deps.recommendRateMax || 20,
    message: 'Rate limit reached on recommendations. Please wait a moment before trying again.',
  });

  const chatRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: deps.chatRateMax || 30,
    message: 'Rate limit reached on chat. Please wait a moment before sending another message.',
  });

  const allowedOrigins = new Set([
    'https://localhost',
    'capacitor://localhost',
    'http://localhost',
    'http://localhost:5173',
    'http://localhost:3001',
    ...String(process.env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ]);

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/v1') || req.path.startsWith('/api/widget')) {
      return next();
    }
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-CSRF-Token, X-Client, X-Request-Id'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    return next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(
    '/images',
    express.static(path.resolve(__dirname, '../public/images'), {
      maxAge: '7d',
      etag: true,
    })
  );
  app.use(sanitizeBodyMiddleware);
  app.use(requireCsrf);

  app.get('/api/health', (_req, res) => {
    // Ensure DB initializes cleanly on health check
    getDb();
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.json(getPublicAppConfig());
  });

  app.get('/api/fashion/brands', (_req, res) => {
    const allowUnverified = allowUnverifiedBrandLinks();
    const brands = loadFashionBrands().filter((b) => b.enabled && (b.verified || allowUnverified));
    res.json({ brands });
  });

  app.post('/api/fashion/outbound', requireAuth, (req, res) => {
    const brandId = String(req.body?.brandId || '').trim();
    const category = String(req.body?.category || 'fashion').trim();
    if (!brandId) {
      return res.status(400).json({ error: 'brandId is required.' });
    }
    const result = recordOutboundClick(getDb(), req.user.id, {
      storeId: `brand:${brandId}`,
      itemName: category,
    });
    return res.json(result);
  });

  // Auth & User management
  app.use('/api/auth', createAuthRouter({ getDb, requireAuth, authRateLimiter }));
  app.use('/api/profile', createProfileRouter({ getDb, requireAuth }));
  app.use('/api/dashboard', createDashboardRouter({ getDb, requireAuth }));
  app.use('/api/recipes', createRecipesRouter({ getDb, requireAuth }));
  app.use('/api/favorites', createFavoritesRouter({ getDb, requireAuth }));
  app.use('/api/history', createHistoryRouter({ getDb, requireAuth }));
  app.use('/api/shopping-list', createShoppingListRouter({ getDb, requireAuth }));
  app.use('/api/feedback', createFeedbackRouter({ getDb, requireAuth }));
  app.use('/api/chat', createChatRouter({
    getDb,
    requireAuth,
    chatRateLimiter,
    generateChatReply: deps.generateChatReply,
  }));
  app.use('/api/planner', createPlannerRouter({ getDb, requireAuth }));
  app.use('/api/travel', createTravelRouter({ getDb, requireAuth, mailer: deps.mailer }));
  app.use('/api/billing', createBillingRouter({ getDb, requireAuth }));
  app.use('/api/b2b', createB2bRouter({ getDb, requireAuth, deps }));
  app.use('/api/admin', createAdminRouter({ getDb, requireAuth }));
  app.use('/api/share', createShareRouter({ getDb, requireAuth }));
  app.use(
    '/api/referrals',
    createReferralRouter({
      getDb,
      requireAuth,
      referralRateLimiter: createRateLimiter({
        windowMs: 60_000,
        max: 30,
        message: 'Too many referral requests. Please try again shortly.',
      }),
    })
  );

  if (deps.generateText) {
    app.locals.generateText = deps.generateText;
  }

  app.get('/s/:token', (req, res) => {
    const db = getDb();
    const shared = getActiveSharedItem(db, req.params.token);
    if (!shared) {
      return res
        .status(404)
        .type('html')
        .send('<!doctype html><html><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>Shared link not found or revoked</h2><a href="/">Go to Pasand AI</a></body></html>');
    }
    const origin = `${req.protocol}://${req.get('host')}`;
    return res.type('html').send(renderPublicShareHtml(shared, origin));
  });

  const apiKeyAuth = createApiKeyAuthMiddleware(getDb);
  app.use(
    '/api/v1',
    createV1Router({
      getDb,
      apiKeyAuth,
      generateValidatedRecommendations,
      deps,
    })
  );
  app.use(createWidgetRouter({ getDb, generateValidatedRecommendations, deps }));
  app.use(createDocsRouter());

  app.post('/api/recommend', requireAuth, recommendRateLimiter, requireAiQuota(getDb), async (req, res) => {
    const startedAt = Date.now();
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const { category, preferences, freeText, feedback, forceRefresh = false } = req.body || {};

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

      const db = getDb();
      const savedPrefs = getPreferencesByUserId(db, req.user.id);
      const effectivePrefs = mergeUserPreferences(category, savedPrefs, preferences || {});
      const dbFeedback = listFeedbackByCategory(db, req.user.id, category);
      const effectiveFeedback = mergeFeedback(dbFeedback, normalizeFeedbackPayload(feedback));
      const cleanFreeText = String(freeText || '').trim();

      const cacheKey = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            userId: req.user.id,
            category,
            effectivePrefs,
            cleanFreeText,
            effectiveFeedback,
          })
        )
        .digest('hex');

      const cached = !forceRefresh ? recommendCache.get(cacheKey) : null;
      if (cached && cached.expiresAt > Date.now()) {
        const entry = addHistoryEntry(db, {
          userId: req.user.id,
          category,
          preferences: effectivePrefs,
          freeText: cleanFreeText,
          recommendations: cached.data.recommendations,
          retrievalFallback: cached.data.retrievalFallback,
          retrievalFallbackReason: cached.data.retrievalFallbackReason,
        });
        console.log(
          JSON.stringify({
            event: 'recommend',
            requestId,
            category,
            status: 200,
            cached: true,
            retrievalHits: cached.data.retrievalCount ?? 0,
            retrievalFallback: Boolean(cached.data.retrievalFallback),
            fallbackReason: cached.data.retrievalFallbackReason ?? null,
            latencyMs: Date.now() - startedAt,
          })
        );
        return res.json({ ...cached.data, cached: true, historyId: entry.id });
      }

      const dbRecipes = category === 'recipes' ? listAllRecipesFromDb(db) : null;
      const data = await generateValidatedRecommendations(
        {
          category,
          preferences: effectivePrefs,
          freeText: cleanFreeText,
          feedback: effectiveFeedback,
          requestId,
          dbRecipes,
        },
        deps
      );

      if (!data.fallbackFromLocal) {
        recommendCache.set(cacheKey, {
          data,
          expiresAt: Date.now() + RECOMMEND_CACHE_TTL_MS,
        });
      }

      const historyEntry = addHistoryEntry(db, {
        userId: req.user.id,
        category,
        preferences: effectivePrefs,
        freeText: cleanFreeText,
        recommendations: data.recommendations,
        retrievalFallback: data.retrievalFallback,
        retrievalFallbackReason: data.retrievalFallbackReason,
      });

      incrementUsageCounter(db, req.user.id, 'ai_recommendations', getDailyPeriodKey());
      recordFairUseMinuteHit(db, req.user.id);
      try {
        tryQualifyAndRewardReferral(db, req.user.id);
      } catch {
        // Non-blocking referral qualification check
      }

      console.log(
        JSON.stringify({
          event: 'recommend',
          requestId,
          category,
          status: 200,
          cached: false,
          retrievalHits: data.retrievalCount ?? 0,
          retrievalFallback: Boolean(data.retrievalFallback),
          fallbackReason: data.retrievalFallbackReason ?? null,
          fallbackFromLocal: Boolean(data.fallbackFromLocal),
          latencyMs: Date.now() - startedAt,
        })
      );

      return res.json({ ...data, historyId: historyEntry.id });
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

  app.post('/api/taste-profile', requireAuth, async (req, res) => {
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    try {
      const db = getDb();
      const body = req.body || {};
      const dbFb = listAllFeedbackForUser(db, req.user.id);
      const dbSaved = getSavedRecommendationsForTaste(db, req.user.id);

      const payload = {
        liked: normalizeTasteItems([...(dbFb.liked || []), ...(body.liked || [])]),
        disliked: normalizeTasteItems([...(dbFb.disliked || []), ...(body.disliked || [])]),
        saved: normalizeTasteItems([...dbSaved, ...(body.saved || [])]),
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

  // Serve built Vite SPA in production when dist/ exists
  if (process.env.NODE_ENV === 'production' && fs.existsSync(DIST_DIR)) {
    app.get('/manifest.webmanifest', (_req, res, next) => {
      const p = path.join(DIST_DIR, 'manifest.webmanifest');
      if (!fs.existsSync(p)) return next();
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.sendFile(p);
    });
    app.get(['/sw.js', '/registerSW.js'], (req, res, next) => {
      const p = path.join(DIST_DIR, req.path.replace(/^\/+/, ''));
      if (!fs.existsSync(p)) return next();
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.sendFile(p);
    });
    app.use(express.static(DIST_DIR));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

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
  defaultGetDb();
  app.listen(PORT, () => {
    console.log(`AI recommender server listening on http://localhost:${PORT}`);
  });
}
