import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const AGENCIES_PATH = path.join(ROOT, 'data', 'travel_agencies.json');

const PHONE_REGEX = /^\+?[0-9]{10,15}$/;

function isValidHttps(urlStr) {
  if (!urlStr) return true;
  try {
    const u = new URL(String(urlStr));
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function main() {
  const raw = JSON.parse(fs.readFileSync(AGENCIES_PATH, 'utf8'));
  const agencies = Array.isArray(raw?.agencies) ? raw.agencies : [];
  const isProd = process.env.NODE_ENV === 'production';

  const errors = [];
  const ids = new Set();

  for (const a of agencies) {
    if (!a.id || ids.has(a.id)) {
      errors.push(`Duplicate or missing agency id: ${a.id}`);
    } else {
      ids.add(a.id);
    }
    if (!a.name || !String(a.name).trim()) {
      errors.push(`Agency ${a.id}: missing name`);
    }
    if (!Array.isArray(a.regionsServed) || a.regionsServed.length === 0) {
      errors.push(`Agency ${a.id}: regionsServed must be non-empty`);
    }
    if (!Array.isArray(a.specialties) || a.specialties.length === 0) {
      errors.push(`Agency ${a.id}: specialties must be non-empty`);
    }
    if (!['budget', 'moderate', 'luxury'].includes(a.priceTier)) {
      errors.push(`Agency ${a.id}: invalid priceTier "${a.priceTier}"`);
    }
    if (!['unverified', 'verified'].includes(a.verificationStatus)) {
      errors.push(`Agency ${a.id}: invalid verificationStatus "${a.verificationStatus}"`);
    }
    if (!isValidHttps(a.websiteUrl)) {
      errors.push(`Agency ${a.id}: websiteUrl must be valid https:// URL`);
    }
    const cleanWa = String(a.whatsappNumber || '').replace(/[\s-]/g, '');
    if (cleanWa && !PHONE_REGEX.test(cleanWa)) {
      errors.push(`Agency ${a.id}: invalid whatsappNumber "${a.whatsappNumber}"`);
    }
    const cleanPhone = String(a.phone || '').replace(/[\s-]/g, '');
    if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
      errors.push(`Agency ${a.id}: invalid phone "${a.phone}"`);
    }
    if (isProd && a.enabled && a.exampleOnly) {
      errors.push(`Agency ${a.id}: exampleOnly=true cannot be enabled in production`);
    }
  }

  if (errors.length > 0) {
    console.error('Travel agencies validation FAILED:\n' + errors.map((e) => ` - ${e}`).join('\n'));
    process.exit(1);
  }

  console.log(
    `✓ Validated ${agencies.length} travel agencies (${agencies.filter((a) => a.verificationStatus === 'verified').length} verified, ${agencies.filter((a) => a.exampleOnly).length} exampleOnly).`
  );
}

main();
