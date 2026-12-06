import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { computeRecipeCost, parseQuantity } from '../rag/cost.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORES_PATH = path.resolve(__dirname, '../../data/grocery_stores.json');
const PACK_SIZES_PATH = path.resolve(__dirname, '../../data/pack_sizes.json');

export function loadGroceryStores() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORES_PATH, 'utf8'));
    return Array.isArray(raw?.stores) ? raw.stores : [];
  } catch {
    return [];
  }
}

export function saveGroceryStores(stores) {
  let existing = {};
  try {
    existing = JSON.parse(fs.readFileSync(STORES_PATH, 'utf8'));
  } catch {
    existing = {};
  }
  const payload = {
    _todo: existing._todo || 'TODO: Manually verify every websiteUrl, searchUrlTemplate, and appStoreLinks entry.',
    stores,
  };
  fs.writeFileSync(STORES_PATH, JSON.stringify(payload, null, 2) + '\n');
  return stores;
}

export function loadPackSizes() {
  try {
    return JSON.parse(fs.readFileSync(PACK_SIZES_PATH, 'utf8'));
  } catch {
    return [];
  }
}

export function filterStoresByCity(stores = [], city = '') {
  const c = String(city || '').trim().toLowerCase();
  return stores.filter((s) => {
    if (!s.enabled) return false;
    if (!c || c === 'all') return true;
    const cities = (s.cities || []).map((x) => String(x).toLowerCase());
    return cities.includes(c) || cities.includes('nationwide');
  });
}

export function buildStoreSearchUrl(store, itemName) {
  if (!store || !store.enabled) return { url: null, isAffiliate: false };
  const encoded = encodeURIComponent(String(itemName || '').trim());
  const useAffiliate = Boolean(store.affiliateUrlTemplate && String(store.affiliateUrlTemplate).trim());
  const tpl = useAffiliate ? String(store.affiliateUrlTemplate) : String(store.searchUrlTemplate || '');
  if (!tpl) return { url: store.websiteUrl || null, isAffiliate: false };
  return {
    url: tpl.replace(/\{query\}/g, encoded),
    isAffiliate: useAffiliate,
  };
}

/**
 * Converts recipe quantities (cups, tbsp, tsp, pieces, g, ml, kg) into practical
 * Pakistani grocery buying units using data/pack_sizes.json and rounds up.
 * If unknown, returns the original quantity unchanged.
 */
export function convertToBuyingUnit(itemName, quantityText, packSizes = loadPackSizes()) {
  const original = String(quantityText || '').trim();
  const nameLower = String(itemName || '').toLowerCase();
  const rule = packSizes.find((p) =>
    (p.keywords || []).some((kw) => nameLower.includes(kw.toLowerCase()))
  );
  if (!rule) return original || '1 pack';

  const parsed = parseQuantity(original);
  if (!parsed || !Number.isFinite(parsed.amount) || parsed.amount <= 0) {
    return original || (rule.mode === 'dozen' ? '1 dozen' : `1 ${rule.unit}`);
  }

  let unitLower = String(parsed.unit || '').toLowerCase();
  let approxGramsOrMl = parsed.amount;
  if (unitLower === 'kg' || unitLower === 'kilogram' || unitLower === 'kilograms' || unitLower === 'l' || unitLower === 'liter' || unitLower === 'liters') {
    approxGramsOrMl = parsed.amount * 1000;
  } else if (unitLower === 'cup' || unitLower === 'cups') {
    approxGramsOrMl = parsed.amount * 240;
  } else if (unitLower === 'tbsp' || unitLower === 'tablespoon' || unitLower === 'tablespoons') {
    approxGramsOrMl = parsed.amount * 15;
  } else if (unitLower === 'tsp' || unitLower === 'teaspoon' || unitLower === 'teaspoons') {
    approxGramsOrMl = parsed.amount * 5;
  } else if (rule.mode !== 'dozen' && (unitLower === '' || unitLower === 'piece' || unitLower === 'pieces' || unitLower === 'pcs')) {
    approxGramsOrMl = parsed.amount * 120;
  }

  if (rule.mode === 'dozen') {
    const dozens = Math.max(1, Math.ceil(parsed.amount / 12));
    return `${dozens} dozen`;
  }
  if (rule.mode === 'liter') {
    const liters = Math.max(1, Math.ceil(approxGramsOrMl / 1000));
    return `${liters} liter${liters > 1 ? 's' : ''}`;
  }
  if (rule.mode === 'kg') {
    const kgs = Math.max(1, Math.ceil(approxGramsOrMl / 1000));
    return `${kgs} kg`;
  }
  if (rule.mode === 'jar') {
    const packs = Math.max(1, Math.ceil(approxGramsOrMl / (rule.packSize || 200)));
    return `${packs} ${rule.unit}`;
  }

  // Default pack rounding (e.g. 500g / 1kg)
  const packs = Math.max(1, Math.ceil(approxGramsOrMl / (rule.packSize || 500)));
  const totalGrams = packs * (rule.packSize || 500);
  if (rule.largePackSize && totalGrams >= rule.largePackSize && totalGrams % 1000 === 0) {
    return `${totalGrams / 1000} ${rule.largeUnit || 'kg'}`;
  }
  if (totalGrams >= 1000 && totalGrams % 500 === 0) {
    return `${totalGrams / 1000} kg`;
  }
  return `${totalGrams} ${rule.unit || 'g'}`;
}

export function isValidWhatsappPhone(phone) {
  const s = String(phone || '').trim().replace(/[\s()-]/g, '');
  if (!s) return true; // optional empty
  // Pakistani: 03XXXXXXXXX, +923XXXXXXXXX, 923XXXXXXXXX; or international E.164 +XXXXXXXXXXX
  return /^(\+92|92|0)3\d{9}$/.test(s) || /^\+[1-9]\d{7,14}$/.test(s);
}

export function getUserGrocerySettings(db, userId) {
  const uid = Number(userId);
  let row = db.prepare('SELECT * FROM user_grocery_settings WHERE user_id = ?').get(uid);
  if (!row) {
    db.prepare('INSERT OR IGNORE INTO user_grocery_settings (user_id) VALUES (?)').run(uid);
    row = db.prepare('SELECT * FROM user_grocery_settings WHERE user_id = ?').get(uid);
  }
  let preferredStores = [];
  try {
    preferredStores = JSON.parse(row.preferred_stores_json || '[]');
  } catch {
    preferredStores = [];
  }
  return {
    city: row.city || 'Lahore',
    preferredStores: Array.isArray(preferredStores) ? preferredStores : [],
    kiryanaName: row.kiryana_name || '',
    kiryanaWhatsapp: row.kiryana_whatsapp || '',
    analyticsOptOut: Boolean(row.analytics_opt_out),
  };
}

export function updateUserGrocerySettings(db, userId, payload = {}) {
  const uid = Number(userId);
  const current = getUserGrocerySettings(db, uid);
  const nextCity = payload.city !== undefined ? String(payload.city).trim() || 'Lahore' : current.city;
  const nextPreferred = Array.isArray(payload.preferredStores)
    ? payload.preferredStores.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
    : current.preferredStores;
  const nextKiryanaName =
    payload.kiryanaName !== undefined ? String(payload.kiryanaName).trim().slice(0, 80) : current.kiryanaName;
  const nextKiryanaWhatsapp =
    payload.kiryanaWhatsapp !== undefined
      ? String(payload.kiryanaWhatsapp).trim().slice(0, 24)
      : current.kiryanaWhatsapp;
  const nextOptOut =
    payload.analyticsOptOut !== undefined ? Boolean(payload.analyticsOptOut) : current.analyticsOptOut;

  db.prepare(`
    INSERT INTO user_grocery_settings (user_id, city, preferred_stores_json, kiryana_name, kiryana_whatsapp, analytics_opt_out)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      city = excluded.city,
      preferred_stores_json = excluded.preferred_stores_json,
      kiryana_name = excluded.kiryana_name,
      kiryana_whatsapp = excluded.kiryana_whatsapp,
      analytics_opt_out = excluded.analytics_opt_out,
      updated_at = datetime('now')
  `).run(
    uid,
    nextCity,
    JSON.stringify(nextPreferred),
    nextKiryanaName,
    nextKiryanaWhatsapp,
    nextOptOut ? 1 : 0
  );

  return getUserGrocerySettings(db, uid);
}

export function recordOutboundClick(db, userId, { storeId, itemName = '' }) {
  const settings = getUserGrocerySettings(db, userId);
  if (settings.analyticsOptOut) {
    return { recorded: false, reason: 'opted_out' };
  }
  const hash = crypto
    .createHash('sha256')
    .update(String(itemName || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 24);
  db.prepare('INSERT INTO outbound_clicks (user_id, store_id, item_name_hash) VALUES (?, ?, ?)').run(
    Number(userId),
    String(storeId),
    hash
  );
  return { recorded: true };
}

export function computeShoppingListEstimate(items = []) {
  const normalized = (items || [])
    .filter((it) => !it.checked)
    .map((it) => ({
      item: it.itemName || it.item_name || it.name || '',
      qty: it.quantity || '',
      unit: '',
    }));
  if (normalized.length === 0) return { estimatedCostRs: null, pricedCount: 0, totalCount: 0 };
  const cost = computeRecipeCost(normalized, { servings: 4 });
  return {
    estimatedCostRs: cost.pricedCount > 0 ? cost.estimatedCostRs : null,
    pricedCount: cost.pricedCount,
    totalCount: normalized.length,
  };
}
