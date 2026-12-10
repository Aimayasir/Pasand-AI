import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { enrichRecipe } from '../server/rag/enrich.js';
import { parseMinutes } from '../server/rag/recipes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RECIPES_PATH = path.join(ROOT, 'data', 'pakistani_recipes.json');

function normalizeTokens(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !['and', 'with', 'style', 'pakistani', 'recipe', 'the', 'ka', 'ki', 'ke'].includes(w))
    .sort();
}

function tokenKey(str) {
  return normalizeTokens(str).join(' ');
}

function jaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function ingredientSet(recipe) {
  const list = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  return new Set(
    list
      .map((i) => String(typeof i === 'string' ? i : i?.name || '').toLowerCase().trim())
      .filter(Boolean)
  );
}

function isValidTime(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  if (/^\s*0\s*(minutes?|mins?|min|hours?|hrs?|hr)?\s*$/i.test(val)) return true;
  return parseMinutes(val) > 0;
}

function validateCandidate(raw) {
  const errs = [];
  if (!raw || typeof raw !== 'object') return ['Not an object'];
  if (typeof raw.recipe_name !== 'string' || !raw.recipe_name.trim()) errs.push('missing recipe_name');
  if (typeof raw.category !== 'string' || !raw.category.trim()) errs.push('missing category');
  if (typeof raw.cuisine !== 'string' || !raw.cuisine.trim()) errs.push('missing cuisine');
  if (raw.servings !== undefined && raw.servings !== 4) errs.push(`servings must be 4 (got ${raw.servings})`);
  if (!isValidTime(raw.preparation_time)) errs.push(`invalid preparation_time "${raw.preparation_time}"`);
  if (!isValidTime(raw.cooking_time)) errs.push(`invalid cooking_time "${raw.cooking_time}"`);
  if (!Array.isArray(raw.ingredients) || raw.ingredients.length === 0) {
    errs.push('ingredients must be non-empty array');
  } else {
    for (const ing of raw.ingredients) {
      if (!ing?.name || !String(ing.name).trim()) errs.push('ingredient missing name');
      if (!ing?.quantity || !String(ing.quantity).trim()) errs.push(`ingredient "${ing?.name}" missing quantity`);
    }
  }
  if (!Array.isArray(raw.instructions) || raw.instructions.length === 0) {
    errs.push('instructions must be non-empty array');
  }
  if (!Array.isArray(raw.serving_suggestions)) {
    errs.push('serving_suggestions must be array');
  }
  return errs;
}

function expandInputPaths(args) {
  const files = [];
  for (const arg of args) {
    if (!arg || arg.startsWith('-')) continue;
    if (arg.includes('*')) {
      const dir = path.resolve(ROOT, path.dirname(arg));
      const pattern = path.basename(arg).replace(/\./g, '\\.').replace(/\*/g, '.*');
      const regex = new RegExp(`^${pattern}$`, 'i');
      if (fs.existsSync(dir)) {
        for (const entry of fs.readdirSync(dir)) {
          if (regex.test(entry)) files.push(path.join(dir, entry));
        }
      }
    } else {
      const abs = path.resolve(ROOT, arg);
      if (fs.existsSync(abs)) files.push(abs);
    }
  }
  return [...new Set(files)];
}

function main() {
  const inputFiles = expandInputPaths(process.argv.slice(2));
  if (inputFiles.length === 0) {
    console.error('Usage: npm run import:recipes -- data/new_recipes/*.json');
    process.exit(1);
  }

  const existing = JSON.parse(fs.readFileSync(RECIPES_PATH, 'utf8'));
  const exactNames = new Set(existing.map((r) => String(r.recipe_name || '').trim().toLowerCase()));
  const fuzzyNames = new Set(existing.map((r) => tokenKey(r.recipe_name)));
  const existingIngs = existing.map((r) => ({
    name: r.recipe_name,
    set: ingredientSet(r),
    nameTokens: new Set(normalizeTokens(r.recipe_name)),
  }));

  let added = 0;
  let skipped = 0;
  let invalid = 0;
  const toAppend = [];

  for (const filePath of inputFiles) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      console.error(`Invalid JSON in ${path.relative(ROOT, filePath)}: ${err.message}`);
      invalid += 1;
      continue;
    }

    const candidates = Array.isArray(parsed) ? parsed : [parsed];
    for (const raw of candidates) {
      const errs = validateCandidate(raw);
      if (errs.length > 0) {
        console.warn(`INVALID [${raw?.recipe_name || 'unnamed'}]: ${errs.join('; ')}`);
        invalid += 1;
        continue;
      }

      const cleanName = raw.recipe_name.trim();
      const lower = cleanName.toLowerCase();
      const fKey = tokenKey(cleanName);
      const ingSet = ingredientSet(raw);
      const nameToks = new Set(normalizeTokens(cleanName));

      if (exactNames.has(lower)) {
        console.log(`SKIP (exact duplicate): ${cleanName}`);
        skipped += 1;
        continue;
      }
      if (fKey && fuzzyNames.has(fKey)) {
        console.log(`SKIP (fuzzy name duplicate): ${cleanName}`);
        skipped += 1;
        continue;
      }

      const overlapMatch = existingIngs.find((ex) => {
        const ingSim = jaccard(ingSet, ex.set);
        const nameSim = jaccard(nameToks, ex.nameTokens);
        return ingSim >= 0.85 && nameSim >= 0.4;
      });
      if (overlapMatch) {
        console.log(`SKIP (ingredient overlap with "${overlapMatch.name}"): ${cleanName}`);
        skipped += 1;
        continue;
      }

      const nextIdx = existing.length + toAppend.length;
      const enriched = enrichRecipe(
        {
          ...raw,
          recipe_name: cleanName,
          servings: 4,
          dataStatus: 'ai_drafted_needs_review',
        },
        nextIdx
      );

      toAppend.push({
        recipe_name: enriched.recipe_name,
        category: enriched.category,
        cuisine: enriched.cuisine,
        servings: 4,
        preparation_time: enriched.preparation_time,
        cooking_time: enriched.cooking_time,
        ingredients: enriched.ingredients,
        instructions: enriched.instructions,
        serving_suggestions: enriched.serving_suggestions,
        id: enriched.id,
        region: enriched.region,
        course: enriched.course,
        diet: enriched.diet,
        allergens: enriched.allergens,
        spiceLevel: enriched.spiceLevel,
        totalMinutes: enriched.totalMinutes,
        dataStatus: 'ai_drafted_needs_review',
      });

      exactNames.add(lower);
      if (fKey) fuzzyNames.add(fKey);
      existingIngs.push({ name: cleanName, set: ingSet, nameTokens: nameToks });
      added += 1;
    }
  }

  if (toAppend.length > 0) {
    const merged = [...existing, ...toAppend];
    fs.writeFileSync(RECIPES_PATH, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  }

  console.log(`\nImport summary: added=${added}, skipped=${skipped}, invalid=${invalid}, total_dataset=${existing.length + toAppend.length}`);
}

main();
