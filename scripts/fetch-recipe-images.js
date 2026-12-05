import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  loadServerEnv,
  sleep,
  extractKeywords,
  findCandidatesForQuery,
} from './image-utils.js';

loadServerEnv();

const recipesPath = path.join(ROOT_DIR, 'data', 'recipes.enriched.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'recipe_image_candidates.json');

const recipes = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));
const existing = fs.existsSync(candidatesPath)
  ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
  : {};

const output = {};
let withCandidates = 0;

for (let i = 0; i < recipes.length; i++) {
  const recipe = recipes[i];
  const prev = existing[recipe.id];
  if (prev?.candidates?.length) {
    output[recipe.id] = prev;
    withCandidates++;
    continue;
  }

  const keywords = extractKeywords(recipe.recipe_name);
  const query = `${recipe.recipe_name} Pakistani food`;
  const candidates = await findCandidatesForQuery(query, keywords, 3, recipe.recipe_name);

  output[recipe.id] = {
    id: recipe.id,
    name: recipe.recipe_name,
    category: recipe.category,
    candidates,
  };

  if (candidates.length > 0) withCandidates++;
  console.log(
    `[${i + 1}/${recipes.length}] ${recipe.id}: ${candidates.length} candidate(s)`
  );
  await sleep(350);
}

fs.writeFileSync(candidatesPath, JSON.stringify(output, null, 2) + '\n');
console.log(
  `Saved ${Object.keys(output).length} recipe candidate entries (${withCandidates} with >=1 candidate) to data/recipe_image_candidates.json`
);
