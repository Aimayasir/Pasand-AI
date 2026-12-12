import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BRANDS_PATH = path.join(ROOT, 'data', 'fashion_brands.json');

function isValidHttps(urlStr, requireQuery = false) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  if (requireQuery && !urlStr.includes('{query}')) return false;
  try {
    const parsed = new URL(urlStr.replace(/\{query\}/g, 'kurta'));
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function main() {
  const raw = JSON.parse(fs.readFileSync(BRANDS_PATH, 'utf8'));
  const brands = Array.isArray(raw?.brands) ? raw.brands : [];
  if (brands.length === 0) {
    console.error('data/fashion_brands.json must contain a non-empty brands array.');
    process.exit(1);
  }

  const errors = [];
  const unverified = [];
  const ids = new Set();

  for (const b of brands) {
    if (!b.id || ids.has(b.id)) {
      errors.push(`Duplicate or missing brand id: ${b.id}`);
    } else {
      ids.add(b.id);
    }
    if (!b.enabled) continue;

    if (!isValidHttps(b.websiteUrl, false)) {
      errors.push(`Brand "${b.name}" (${b.id}): websiteUrl must be valid https:// URL`);
    }
    if (!isValidHttps(b.searchUrlTemplate, true)) {
      errors.push(`Brand "${b.name}" (${b.id}): searchUrlTemplate must be valid https:// URL containing {query}`);
    }
    if (b.affiliateUrlTemplate && !isValidHttps(b.affiliateUrlTemplate, true)) {
      errors.push(`Brand "${b.name}" (${b.id}): affiliateUrlTemplate must be empty or valid https:// URL containing {query}`);
    }
    if (!b.verified) {
      unverified.push(`${b.name} (${b.id}): ${b.searchUrlTemplate}`);
    }
  }

  if (errors.length > 0) {
    console.error('Fashion brands validation FAILED:\n' + errors.map((e) => ` - ${e}`).join('\n'));
    process.exit(1);
  }

  console.log(`✓ Validated ${brands.length} Pakistani fashion brands (${brands.filter((b) => b.enabled).length} enabled).`);
  if (unverified.length > 0) {
    console.log(`\nUnverified brands needing manual URL check (${unverified.length}):`);
    unverified.forEach((line) => console.log(` - ${line}`));
  }
}

main();
