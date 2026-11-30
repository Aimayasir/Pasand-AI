import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRICES_PATH = path.resolve(__dirname, '../../data/ingredient_prices.json');

let pricesCache = null;

function loadPrices() {
  if (pricesCache) return pricesCache;
  try {
    pricesCache = JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8'));
  } catch {
    pricesCache = {};
  }
  return pricesCache;
}

export function resetPricesCache() {
  pricesCache = null;
}

function findPriceEntry(ingredientName, prices) {
  const target = String(ingredientName || '').trim().toLowerCase();
  if (!target) return null;
  for (const [key, value] of Object.entries(prices)) {
    if (key.trim().toLowerCase() === target) return { key, ...value };
  }
  return null;
}

/**
 * Cost from ingredient_prices.json only — never invents prices.
 * Until qty↔unit conversion exists, each priced ingredient contributes its
 * listed priceRs once (rough line estimate for the recipe as written).
 */
export function computeRecipeCost(ingredients = []) {
  const prices = loadPrices();
  const list = Array.isArray(ingredients) ? ingredients : [];

  let knownTotal = 0;
  let pricedCount = 0;
  let missingCount = 0;
  const missingNames = [];

  for (const ing of list) {
    const name = ing?.item || ing?.name || '';
    const entry = findPriceEntry(name, prices);
    if (!entry || entry.priceRs == null || !Number.isFinite(Number(entry.priceRs))) {
      missingCount += 1;
      if (name) missingNames.push(String(name));
      continue;
    }
    knownTotal += Number(entry.priceRs);
    pricedCount += 1;
  }

  if (list.length === 0 || pricedCount === 0) {
    return {
      estimatedCostRs: null,
      costLabel: 'estimate unavailable',
      pricedCount: 0,
      missingCount: list.length,
      missingNames,
    };
  }

  const rounded = Math.round(knownTotal);
  if (missingCount === 0) {
    return {
      estimatedCostRs: rounded,
      costLabel: `Rs ${rounded.toLocaleString('en-PK')}`,
      pricedCount,
      missingCount: 0,
      missingNames: [],
    };
  }

  const low = rounded;
  const high = Math.round(knownTotal * 1.4);
  return {
    estimatedCostRs: null,
    costLabel: `Rs ${low.toLocaleString('en-PK')}–${high.toLocaleString('en-PK')} (partial)`,
    pricedCount,
    missingCount,
    missingNames,
  };
}
