import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORES_PATH = path.resolve(__dirname, '../data/grocery_stores.json');

export function validateStoresConfig(storesPath = STORES_PATH) {
  const raw = JSON.parse(fs.readFileSync(storesPath, 'utf8'));
  const stores = Array.isArray(raw?.stores) ? raw.stores : [];
  const errors = [];

  if (stores.length === 0) {
    errors.push('No stores defined in data/grocery_stores.json');
  }

  const seenIds = new Set();
  for (const store of stores) {
    if (!store.id) {
      errors.push('Store missing id');
      continue;
    }
    if (seenIds.has(store.id)) {
      errors.push(`Duplicate store id: ${store.id}`);
    }
    seenIds.add(store.id);

    if (store.enabled) {
      const tpl = String(store.searchUrlTemplate || '');
      let validHttps = false;
      try {
        const u = new URL(tpl.replace('{query}', 'test'));
        validHttps = u.protocol === 'https:';
      } catch {
        validHttps = false;
      }
      if (!validHttps || !tpl.includes('{query}')) {
        errors.push(`Enabled store "${store.id}" must have a valid https searchUrlTemplate containing {query}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, count: stores.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const res = validateStoresConfig();
  if (!res.ok) {
    console.error('Store validation FAILED:');
    for (const e of res.errors) console.error(' -', e);
    process.exit(1);
  }
  console.log(`Grocery stores validation OK (${res.count} stores).`);
}
