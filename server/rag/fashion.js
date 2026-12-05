import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const FASHION_CATALOG_PATH = path.join(ROOT_DIR, 'data', 'fashion_catalog.json');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

let cachedCatalog = null;

export function loadFashionCatalog(force = false) {
  if (cachedCatalog && !force) return cachedCatalog;
  if (!fs.existsSync(FASHION_CATALOG_PATH)) {
    cachedCatalog = [];
    return cachedCatalog;
  }
  cachedCatalog = JSON.parse(fs.readFileSync(FASHION_CATALOG_PATH, 'utf8'));
  return cachedCatalog;
}

function publicFileExists(webPath) {
  if (!webPath || typeof webPath !== 'string') return false;
  if (!webPath.startsWith('/images/')) return false;
  const rel = webPath.replace(/^\/+/, '');
  return fs.existsSync(path.join(PUBLIC_DIR, rel));
}

function mapBudgetRange(budget = '') {
  const b = String(budget).toLowerCase();
  if (b.includes('budget') || b.includes('low') || b.includes('under 5000')) return 'budget';
  if (b.includes('luxury') || b.includes('high') || b.includes('premium')) return 'luxury';
  if (b.includes('mid')) return 'mid';
  return null;
}

/**
 * Deterministic scoring of Pakistani fashion catalog items against user preferences & freeText.
 */
export function retrieveFashionCandidates(preferences = {}, freeText = '', limit = 10) {
  const catalog = loadFashionCatalog();
  const occasion = String(preferences.occasion || '').toLowerCase();
  const season = String(preferences.season || '').toLowerCase();
  const style = String(preferences.style || '').toLowerCase();
  const gender = String(preferences.gender || '').toLowerCase();
  const colors = String(preferences.colors || '').toLowerCase();
  const budgetTarget = mapBudgetRange(preferences.budget || '');
  const free = String(freeText || '').toLowerCase();
  const queryTokens = `${occasion} ${season} ${style} ${gender} ${colors} ${free}`
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 3);

  const scored = catalog.map((item) => {
    let score = 1;
    const itemGender = String(item.gender || 'unisex').toLowerCase();
    if (gender && gender !== 'any' && gender !== 'all') {
      if (itemGender === gender || itemGender === 'unisex') score += 5;
      else score -= 6;
    }

    const occasions = (item.occasion || []).map((o) => o.toLowerCase());
    if (occasion && occasions.some((o) => o.includes(occasion) || occasion.includes(o))) {
      score += 6;
    }

    const seasons = (item.season || []).map((s) => s.toLowerCase());
    if (season && (seasons.includes(season) || seasons.includes('all-season'))) {
      score += 4;
    }

    if (style && (item.category.toLowerCase().includes(style) || item.tags.some((t) => t.toLowerCase().includes(style)))) {
      score += 4;
    }

    if (colors && item.colors.some((c) => c.toLowerCase().includes(colors) || colors.includes(c.toLowerCase()))) {
      score += 3;
    }

    if (budgetTarget && item.budgetLevel === budgetTarget) {
      score += 3;
    }

    const haystack = [
      item.name,
      item.category,
      item.fabric,
      item.region,
      ...(item.tags || []),
      ...(item.occasion || []),
      ...(item.colors || []),
    ]
      .join(' ')
      .toLowerCase();

    for (const tok of queryTokens) {
      if (haystack.includes(tok)) score += 1.5;
    }

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Verifies catalogItemIds against fashion_catalog.json, drops unknown IDs,
 * strips any AI-invented image URLs, and attaches 1-3 verified local photos.
 */
export function attachVerifiedFashionPhotos(recommendations = []) {
  if (!Array.isArray(recommendations)) return [];
  const catalog = loadFashionCatalog();
  const byId = new Map(catalog.map((item) => [item.id, item]));

  return recommendations.map((rec) => {
    if (!rec || typeof rec !== 'object') return rec;
    const clean = { ...rec };
    delete clean.imageUrl;
    delete clean.image_url;
    delete clean.image;
    delete clean.photos;

    const rawIds = [
      ...(Array.isArray(clean.catalogItemIds) ? clean.catalogItemIds : []),
      ...(clean.catalogItemId ? [clean.catalogItemId] : []),
    ];
    const verifiedIds = [...new Set(rawIds.filter((id) => byId.has(id)))];

    const photos = [];
    for (const id of verifiedIds) {
      const item = byId.get(id);
      if (!item || item.imageStatus !== 'approved') continue;
      for (const img of item.images || []) {
        if (photos.length >= 3) break;
        if (!publicFileExists(img.imageFile)) continue;
        photos.push({
          catalogItemId: id,
          itemName: item.name,
          imageUrl: img.imageFile,
          imageCredit: img.imageCredit || null,
          imageLicense: img.imageLicense || null,
          imageSource: img.imageSource || 'placeholder',
          imageSourceUrl: img.imageSourceUrl || null,
        });
      }
      if (photos.length >= 3) break;
    }

    return {
      ...clean,
      catalogItemIds: verifiedIds,
      photos,
      imageUrl: photos[0]?.imageUrl || null,
      imageCredit: photos[0]?.imageCredit || null,
      imageLicense: photos[0]?.imageLicense || null,
      imageSource: photos[0]?.imageSource || 'placeholder',
      imageSourceUrl: photos[0]?.imageSourceUrl || null,
    };
  });
}
