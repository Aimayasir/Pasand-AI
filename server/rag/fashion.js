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

export function normalizeFashionGender(val) {
  const s = String(val || '').trim().toLowerCase();
  if (['female', 'women', 'woman', 'ladies'].includes(s)) return 'female';
  if (['male', 'men', 'man', 'gents'].includes(s)) return 'male';
  return 'both';
}

export function catalogGenderToOutput(catalogGender) {
  const g = String(catalogGender || 'unisex').trim().toLowerCase();
  if (g === 'women' || g === 'female') return 'female';
  if (g === 'men' || g === 'male') return 'male';
  return 'unisex';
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

export function isGenderCompatible(itemGender, requestedGender) {
  const req = normalizeFashionGender(requestedGender);
  const out = catalogGenderToOutput(itemGender);
  if (req === 'both') return true;
  if (req === 'female') return out === 'female' || out === 'unisex';
  if (req === 'male') return out === 'male' || out === 'unisex';
  return true;
}

/**
 * Deterministic scoring of Pakistani fashion catalog items against user preferences & freeText.
 * Strictly filters by requested fashionGender ('female' | 'male' | 'both').
 */
export function retrieveFashionCandidates(preferences = {}, freeText = '', limit = 10) {
  const catalog = loadFashionCatalog();
  const occasion = String(preferences.occasion || '').toLowerCase();
  const season = String(preferences.season || '').toLowerCase();
  const style = String(preferences.style || '').toLowerCase();
  const reqGender = normalizeFashionGender(
    preferences.fashionGender || preferences.gender || preferences.audience || 'both'
  );
  const colors = String(preferences.colors || '').toLowerCase();
  const budgetTarget = mapBudgetRange(preferences.budget || '');
  const free = String(freeText || '').toLowerCase();
  const queryTokens = `${occasion} ${season} ${style} ${colors} ${free}`
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 3);

  const filtered = catalog.filter((item) => isGenderCompatible(item.gender, reqGender));

  const scored = filtered.map((item) => {
    let score = 1;
    const outG = catalogGenderToOutput(item.gender);
    if (reqGender !== 'both' && outG === reqGender) {
      score += 4;
    }

    const occasions = (item.occasion || []).map((o) => o.toLowerCase());
    if (occasion && occasions.some((o) => o.includes(occasion) || occasion.includes(o))) {
      score += 6;
    }

    const seasons = (item.season || []).map((s) => s.toLowerCase());
    if (season && (seasons.includes(season) || seasons.includes('all-season'))) {
      score += 4;
    }

    if (
      style &&
      (item.category.toLowerCase().includes(style) ||
        item.tags.some((t) => t.toLowerCase().includes(style)))
    ) {
      score += 4;
    }

    if (
      colors &&
      item.colors.some((c) => c.toLowerCase().includes(colors) || colors.includes(c.toLowerCase()))
    ) {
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

  // For "both", ensure a balanced mix of women's and men's items in the candidate list
  if (reqGender === 'both') {
    const women = scored.filter((s) => catalogGenderToOutput(s.item.gender) === 'female');
    const men = scored.filter((s) => catalogGenderToOutput(s.item.gender) === 'male');
    const unisex = scored.filter((s) => catalogGenderToOutput(s.item.gender) === 'unisex');
    const mixed = [];
    const maxPer = Math.ceil(limit / 2);
    for (let i = 0; i < maxPer; i++) {
      if (women[i]) mixed.push(women[i].item);
      if (men[i]) mixed.push(men[i].item);
    }
    for (const u of unisex) {
      if (mixed.length < limit) mixed.push(u.item);
    }
    return mixed.slice(0, limit);
  }

  return scored.slice(0, limit).map((s) => s.item);
}

export function buildFashionCardFromCatalogItem(item) {
  const outGender = catalogGenderToOutput(item.gender);
  return {
    catalogItemIds: [item.id],
    title: item.name,
    gender: outGender,
    pieces: [
      { item: item.name, notes: `${item.fabric} (${item.region})` },
      {
        item: 'Footwear & Accessories',
        notes: `Pair with ${item.colors.slice(0, 2).join(' & ')} accents`,
      },
    ],
    colorPalette: item.colors,
    estimatedCostRs: item.estimatedCostRs || 5000,
    whereToShop: item.whereToShop || ['J.', 'Khaadi', 'Sapphire', 'Local Boutiques'],
    whyRecommended: `Matched from our Pakistani fashion catalog (${outGender}) for ${(
      item.occasion || ['casual']
    )
      .slice(0, 2)
      .join('/')} (${(item.season || ['all-season']).join('/')}) in ${item.fabric}.`,
  };
}

/**
 * Verifies catalogItemIds against fashion_catalog.json, enforces fashionGender,
 * drops mismatched/unknown IDs, strips AI-invented image URLs, and attaches 1-3 verified photos.
 */
export function attachVerifiedFashionPhotos(recommendations = [], fashionGender = 'both') {
  if (!Array.isArray(recommendations)) return [];
  const catalog = loadFashionCatalog();
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const reqGender = normalizeFashionGender(fashionGender);

  const output = [];
  for (const rec of recommendations) {
    if (!rec || typeof rec !== 'object') continue;
    const clean = { ...rec };
    delete clean.imageUrl;
    delete clean.image_url;
    delete clean.image;
    delete clean.photos;

    const rawIds = [
      ...(Array.isArray(clean.catalogItemIds) ? clean.catalogItemIds : []),
      ...(clean.catalogItemId ? [clean.catalogItemId] : []),
    ];
    const verifiedIds = [...new Set(rawIds.filter((id) => byId.has(id)))].filter((id) =>
      isGenderCompatible(byId.get(id)?.gender, reqGender)
    );

    const inferredGender = clean.gender
      ? catalogGenderToOutput(clean.gender)
      : verifiedIds[0]
        ? catalogGenderToOutput(byId.get(verifiedIds[0])?.gender)
        : reqGender === 'both'
          ? 'unisex'
          : reqGender;

    // Server-side gender enforcement: drop mismatched outfits
    if (reqGender === 'male' && inferredGender === 'female') continue;
    if (reqGender === 'female' && inferredGender === 'male') continue;

    const photos = [];
    for (const id of verifiedIds) {
      const item = byId.get(id);
      if (!item || item.imageStatus !== 'approved') continue;
      // Never attach a female photo to a male outfit or vice versa
      if (!isGenderCompatible(item.gender, inferredGender === 'unisex' ? reqGender : inferredGender)) {
        continue;
      }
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

    output.push({
      ...clean,
      gender: inferredGender,
      catalogItemIds: verifiedIds,
      photos,
      imageUrl: photos[0]?.imageUrl || null,
      imageCredit: photos[0]?.imageCredit || null,
      imageLicense: photos[0]?.imageLicense || null,
      imageSource: photos[0]?.imageSource || 'placeholder',
      imageSourceUrl: photos[0]?.imageSourceUrl || null,
    });
  }

  return output;
}
