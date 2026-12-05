import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const RECIPE_IMAGES_PATH = path.join(ROOT_DIR, 'data', 'recipe_images.json');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

let cachedMap = null;

export function loadRecipeImages(force = false) {
  if (cachedMap && !force) return cachedMap;
  if (!fs.existsSync(RECIPE_IMAGES_PATH)) {
    cachedMap = {};
    return cachedMap;
  }
  cachedMap = JSON.parse(fs.readFileSync(RECIPE_IMAGES_PATH, 'utf8'));
  return cachedMap;
}

function publicFileExists(webPath) {
  if (!webPath || typeof webPath !== 'string') return false;
  if (!webPath.startsWith('/images/')) return false;
  const rel = webPath.replace(/^\/+/, '');
  const full = path.join(PUBLIC_DIR, rel);
  return fs.existsSync(full);
}

/**
 * Returns verified image metadata for a recipe ID ONLY if approved and present on disk.
 * Never returns external or model-invented URLs.
 */
export function getVerifiedRecipeImage(recipeId) {
  if (!recipeId) return null;
  const map = loadRecipeImages();
  const entry = map[recipeId];
  if (!entry || entry.imageStatus !== 'approved') return null;
  if (!publicFileExists(entry.imageFile)) return null;
  return {
    imageUrl: entry.imageFile,
    imageCredit: entry.imageCredit || null,
    imageLicense: entry.imageLicense || null,
    imageSource: entry.imageSource || 'placeholder',
    imageSourceUrl: entry.imageSourceUrl || null,
  };
}

/**
 * Strips any untrusted imageUrl from recommendations and attaches verified local photos
 * keyed by sourceRecipeId (or recipeId / id).
 */
export function attachVerifiedRecipeImages(recommendations = []) {
  if (!Array.isArray(recommendations)) return [];
  return recommendations.map((rec) => {
    if (!rec || typeof rec !== 'object') return rec;
    const clean = { ...rec };
    delete clean.imageUrl;
    delete clean.image_url;
    delete clean.image;

    const id = clean.sourceRecipeId || clean.recipeId || clean.id || null;
    const verified = getVerifiedRecipeImage(id);
    if (verified) {
      return {
        ...clean,
        ...verified,
      };
    }
    return {
      ...clean,
      imageUrl: null,
      imageCredit: null,
      imageLicense: null,
      imageSource: 'placeholder',
      imageSourceUrl: null,
    };
  });
}
