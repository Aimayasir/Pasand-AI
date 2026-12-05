import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './image-utils.js';

const recipesPath = path.join(ROOT_DIR, 'data', 'recipes.enriched.json');
const recipeImagesPath = path.join(ROOT_DIR, 'data', 'recipe_images.json');
const fashionCatalogPath = path.join(ROOT_DIR, 'data', 'fashion_catalog.json');

const errors = [];

// 1. Validate recipe_images.json
const recipes = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));
const recipeIds = new Set(recipes.map((r) => r.id));
if (recipeIds.size !== recipes.length) {
  errors.push('Duplicate recipe IDs detected in data/recipes.enriched.json');
}

const recipeImages = JSON.parse(fs.readFileSync(recipeImagesPath, 'utf8'));
let approvedRecipes = 0;
for (const [id, meta] of Object.entries(recipeImages)) {
  if (!recipeIds.has(id)) {
    errors.push(`recipe_images.json contains unknown recipe id: ${id}`);
  }
  if (meta.imageStatus === 'approved') {
    approvedRecipes++;
    if (!meta.imageFile) {
      errors.push(`Approved recipe ${id} is missing imageFile`);
    } else {
      const rel = meta.imageFile.replace(/^\/+/, '');
      const fullPath = path.join(ROOT_DIR, 'public', rel);
      if (!fs.existsSync(fullPath)) {
        errors.push(`Approved recipe ${id} missing file on disk: public/${rel}`);
      }
    }
  }
}

// 2. Validate fashion_catalog.json
const fashionCatalog = JSON.parse(fs.readFileSync(fashionCatalogPath, 'utf8'));
const fashionIds = new Set();
let approvedFashion = 0;
for (const item of fashionCatalog) {
  if (!item.id) {
    errors.push('Fashion item missing id');
    continue;
  }
  if (fashionIds.has(item.id)) {
    errors.push(`Duplicate fashion catalog id: ${item.id}`);
  }
  fashionIds.add(item.id);

  if (item.imageStatus === 'approved') {
    approvedFashion++;
    if (!Array.isArray(item.images) || item.images.length === 0) {
      errors.push(`Approved fashion item ${item.id} has no images array`);
    } else {
      for (const img of item.images) {
        if (!img.imageFile) {
          errors.push(`Approved fashion item ${item.id} has image entry without imageFile`);
          continue;
        }
        const rel = img.imageFile.replace(/^\/+/, '');
        const fullPath = path.join(ROOT_DIR, 'public', rel);
        if (!fs.existsSync(fullPath)) {
          errors.push(`Approved fashion item ${item.id} missing file: public/${rel}`);
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error('Image validation FAILED:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}

console.log(
  `Image validation OK: ${Object.keys(recipeImages).length} recipes (${approvedRecipes} approved), ${fashionCatalog.length} fashion items (${approvedFashion} approved).`
);
