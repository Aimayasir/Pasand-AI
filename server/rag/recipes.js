import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { embedText, getEmbedModelName, truncateForEmbedding } from './embeddings.js';
import { recipeMatchesDietPreference } from './diet.js';
import { topKByCosine } from './vector.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INDEX_PATH = path.resolve(__dirname, '../../data/recipes.index.json');
const RECIPES_PATH = path.resolve(__dirname, '../../data/pakistani_recipes.json');

let indexCache = null;
let recipesById = null;

export function parseMinutes(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.round(value));
  }
  const text = String(value || '').trim().toLowerCase();
  if (!text) return 0;

  let total = 0;
  let matchedUnit = false;

  const hourRegex = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr|h)\b/g;
  for (const m of text.matchAll(hourRegex)) {
    total += Number(m[1]) * 60;
    matchedUnit = true;
  }

  const minRegex = /(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min|m)\b/g;
  for (const m of text.matchAll(minRegex)) {
    total += Number(m[1]);
    matchedUnit = true;
  }

  if (matchedUnit) return Math.round(total);

  const fallback = text.match(/(\d+(?:\.\d+)?)/);
  return fallback ? Math.round(Number(fallback[1])) : 0;
}

export function totalRecipeMinutes(recipe) {
  return parseMinutes(recipe.preparation_time) + parseMinutes(recipe.cooking_time);
}

export function slugId(recipeName, index) {
  const base = String(recipeName || 'recipe')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${base || 'recipe'}-${String(index + 1).padStart(3, '0')}`;
}

export function buildEmbeddingText({ recipe_name, tags, diet, ingredients }) {
  // Prefer name + diet + tags + main ingredient names; stay under embed input limit.
  const names = (ingredients || [])
    .map((i) => (typeof i === 'string' ? i : i?.name || i?.item || ''))
    .filter(Boolean);
  const mainIngredients = names.slice(0, 16).join(', ');
  const tagStr = Array.isArray(tags) ? tags.slice(0, 8).join(', ') : '';
  const text = [
    `Recipe: ${recipe_name}`,
    `Tags: ${tagStr}`,
    `Diet: ${diet}`,
    `Main ingredients: ${mainIngredients}`,
  ].join('\n');
  return truncateForEmbedding(text);
}

export function deriveTags(recipe) {
  const tags = [];
  if (recipe.category) tags.push(recipe.category);
  if (recipe.cuisine) tags.push(recipe.cuisine);
  for (const s of recipe.serving_suggestions || []) {
    if (typeof s === 'string' && s.trim()) tags.push(s.trim());
  }
  return [...new Set(tags)].slice(0, 8);
}

function loadRecipesById() {
  if (recipesById) return recipesById;
  const arr = JSON.parse(fs.readFileSync(RECIPES_PATH, 'utf8'));
  const map = new Map();
  arr.forEach((recipe, index) => {
    const id = slugId(recipe.recipe_name, index);
    map.set(id, { ...recipe, id });
  });
  recipesById = map;
  return map;
}

export function loadRecipeIndex() {
  if (indexCache) return indexCache;
  if (!fs.existsSync(INDEX_PATH)) {
    const err = new Error(
      'Recipe index missing. Run: node server/scripts/build-index.js'
    );
    err.status = 503;
    err.code = 'index_missing';
    throw err;
  }
  const loaded = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  const expectedModel = getEmbedModelName();
  const indexModel = loaded?.model;
  if (!indexModel || indexModel !== expectedModel) {
    const err = new Error(
      `Recipe index was built with model "${indexModel || 'unknown'}" but GEMINI_EMBED_MODEL is "${expectedModel}". Rebuild with: npm run build:index`
    );
    err.status = 503;
    err.code = 'index_model_mismatch';
    throw err;
  }
  indexCache = loaded;
  return indexCache;
}

export function resetRecipeCaches() {
  indexCache = null;
  recipesById = null;
}

export function getFullRecipe(id) {
  return loadRecipesById().get(id) || null;
}

export function maxMinutesFromPreference(cookingTime) {
  const text = String(cookingTime || '').toLowerCase();
  if (!text) return Infinity;
  if (text.includes('under 15') || text.includes('quick')) return 15;
  if (text.includes('20') || text.includes('30')) return 30;
  if (text.includes('40') || text.includes('50')) return 50;
  if (text.includes('1 hour') || text.includes('slow')) return Infinity;
  const n = parseMinutes(text);
  return n > 0 ? n : Infinity;
}

export function buildQueryText({ preferences = {}, freeText = '', feedback = {} }) {
  const likedTags = (feedback.liked || [])
    .flatMap((item) => (Array.isArray(item?.tags) ? item.tags : []))
    .filter(Boolean)
    .slice(0, 12);

  return [
    `Diet: ${preferences.diet || 'Any'}`,
    `Cuisine: ${preferences.cuisine || 'Any'}`,
    `Cooking time: ${preferences.cookingTime || 'Any'}`,
    `Allergies: ${preferences.allergies || 'None'}`,
    `Budget: ${preferences.budget || 'Any'}`,
    `Free text: ${String(freeText || '').trim() || '(none)'}`,
    `Liked tags: ${likedTags.join(', ') || '(none)'}`,
  ].join('\n');
}

const MIN_SCORE = 0.25;
const TOP_K = 8;
const MIN_K = 5;

/**
 * Hard-filter then cosine retrieve. Returns { hits, retrievalFallback, reason }.
 */
export async function retrieveRecipes({ preferences, freeText, feedback }, deps = {}) {
  const loadIndex = deps.loadRecipeIndex || loadRecipeIndex;
  const embed = deps.embedText || embedText;

  const index = loadIndex();
  const items = Array.isArray(index.items) ? index.items : [];
  if (items.length === 0) {
    return { hits: [], retrievalFallback: true, reason: 'no_hits' };
  }

  const dietPref = preferences?.diet;
  const maxMinutes = maxMinutesFromPreference(preferences?.cookingTime);

  const filtered = items.filter((item) => {
    if (!recipeMatchesDietPreference(item.diet, dietPref)) return false;
    if (Number.isFinite(maxMinutes) && maxMinutes < Infinity) {
      const mins = Number(item.totalMinutes) || 0;
      if (mins > maxMinutes) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    return { hits: [], retrievalFallback: true, reason: 'hard_filter_empty' };
  }

  const queryText = truncateForEmbedding(buildQueryText({ preferences, freeText, feedback }));
  const queryEmbedding = await embed(queryText, 'RETRIEVAL_QUERY');
  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) {
    const err = new Error('Embedding API returned an empty vector.');
    err.status = 502;
    err.code = 'embed_failed';
    err.retryable = true;
    throw err;
  }

  const k = Math.min(TOP_K, Math.max(MIN_K, Math.min(filtered.length, TOP_K)));
  const ranked = topKByCosine(queryEmbedding, filtered, k);

  const relevant = ranked.filter((r) => r.score >= MIN_SCORE);
  if (relevant.length === 0) {
    return { hits: [], retrievalFallback: true, reason: 'low_similarity' };
  }

  const hits = relevant.map(({ item, score }) => {
    const full = getFullRecipe(item.id);
    return {
      id: item.id,
      score,
      recipe_name: item.recipe_name,
      diet: item.diet,
      tags: item.tags,
      totalMinutes: item.totalMinutes,
      category: item.category,
      servings: full?.servings ?? item.servings,
      ingredients: full?.ingredients || [],
      instructions: full?.instructions || [],
      serving_suggestions: full?.serving_suggestions || [],
      preparation_time: full?.preparation_time,
      cooking_time: full?.cooking_time,
    };
  });

  return { hits, retrievalFallback: false, reason: null };
}
