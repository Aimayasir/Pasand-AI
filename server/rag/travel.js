import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const TRAVEL_DATA_PATH = path.join(ROOT, 'data', 'travel_destinations.json');

let travelCache = null;

export function resetTravelCache() {
  travelCache = null;
}

export function loadTravelDestinations(dataPath = TRAVEL_DATA_PATH) {
  if (travelCache && dataPath === TRAVEL_DATA_PATH) return travelCache;
  try {
    const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    if (dataPath === TRAVEL_DATA_PATH) travelCache = raw;
    return raw;
  } catch {
    return [];
  }
}

function mapPreferenceToCategory(prefText) {
  const s = String(prefText || '').toLowerCase();
  const matched = new Set();
  if (/(mountain|hill|northern|hunza|skardu|swat|naran|kaghan|murree|neelum|trek|adventure)/.test(s)) {
    matched.add('mountains');
  }
  if (/(heritage|historic|fort|mosque|ruin|museum|culture|cultural|lahore|taxila|mohenjo)/.test(s)) {
    matched.add('heritage');
  }
  if (/(beach|coast|coastal|sea|island|gwadar|makran|kund|clifton|astola)/.test(s)) {
    matched.add('beach');
  }
  if (/(lake|jheel|attabad|saiful|kachura|banjosa|ratti|phander)/.test(s)) {
    matched.add('lake');
  }
  if (/(city|urban|islamabad|karachi|lahore|shopping|food)/.test(s)) {
    matched.add('city');
  }
  return matched;
}

function mapBudgetLevel(budgetPref) {
  const s = String(budgetPref || '').toLowerCase();
  if (/(budget|backpacker|economy|low)/.test(s)) return 'budget';
  if (/(luxury|premium|resort|high)/.test(s)) return 'luxury';
  if (/(moderate|mid)/.test(s)) return 'moderate';
  return '';
}

export function isTravelOutOfDataset(preferences = {}, freeText = '') {
  const scope = String(preferences?.tripScope || '').toLowerCase();
  if (scope.includes('international')) return true;
  const text = `${preferences?.destinationType || ''} ${freeText || ''}`.toLowerCase();
  return /(dubai|london|paris|turkey|istanbul|baku|malaysia|thailand|europe|usa|uk|saudi|umrah|international)/.test(text);
}

export function retrieveTravelDestinations(
  { preferences = {}, freeText = '', feedback = {}, limit = 8 } = {},
  destinations = loadTravelDestinations()
) {
  if (!Array.isArray(destinations) || destinations.length === 0) {
    return { retrievalFallback: true, reason: 'dataset_empty', hits: [] };
  }

  if (isTravelOutOfDataset(preferences, freeText)) {
    return { retrievalFallback: true, reason: 'destination_out_of_dataset', hits: [] };
  }

  const wantedCategories = mapPreferenceToCategory(
    `${preferences?.destinationType || ''} ${preferences?.interests || ''} ${freeText || ''}`
  );
  const wantedBudget = mapBudgetLevel(preferences?.budget);
  const queryTokens = String(freeText || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const likedTitles = new Set(
    (feedback?.liked || []).map((l) => String(typeof l === 'string' ? l : l?.title || '').toLowerCase())
  );
  const dislikedTitles = new Set(
    (feedback?.disliked || []).map((d) => String(typeof d === 'string' ? d : d?.title || '').toLowerCase())
  );

  const scored = destinations.map((dest) => {
    let score = 1.0;

    if (wantedCategories.size > 0 && wantedCategories.has(dest.category)) {
      score += 3.0;
    }
    if (wantedBudget && dest.budgetLevel === wantedBudget) {
      score += 1.5;
    }

    const hay = `${dest.name} ${dest.province} ${dest.city} ${dest.category} ${dest.bestSeason}`.toLowerCase();
    for (const tok of queryTokens) {
      if (hay.includes(tok)) score += 2.5;
    }

    const nameLower = dest.name.toLowerCase();
    for (const l of likedTitles) {
      if (l && (nameLower.includes(l) || l.includes(nameLower))) score += 1.2;
    }
    for (const d of dislikedTitles) {
      if (d && (nameLower.includes(d) || d.includes(nameLower))) score -= 2.5;
    }

    // Prefer destinations that have a verified image file
    if (dest.imageFile) score += 0.5;

    return { dest, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const hits = scored.slice(0, limit).map((x) => x.dest);

  return {
    retrievalFallback: false,
    reason: null,
    hits,
  };
}

export function attachVerifiedTravelPhotos(
  recommendations = [],
  destinations = loadTravelDestinations(),
  { allowGenericFallback = false } = {}
) {
  const byId = new Map(destinations.map((d) => [d.id, d]));
  const byName = new Map(destinations.map((d) => [d.name.toLowerCase(), d]));

  const sanitized = [];
  for (const rawRec of recommendations) {
    if (!rawRec || typeof rawRec !== 'object') continue;

    // Never allow any image URL invented by the model
    const {
      imageUrl: _drop1,
      image: _drop2,
      photoUrl: _drop3,
      thumbnail: _drop4,
      ...rec
    } = rawRec;

    const matchedDest =
      (rec.destinationId && byId.get(String(rec.destinationId))) ||
      (rec.destination && byName.get(String(rec.destination).toLowerCase())) ||
      null;

    if (!matchedDest && !allowGenericFallback) {
      // Drop unknown destinationId when grounded
      continue;
    }

    if (!matchedDest) {
      sanitized.push({
        ...rec,
        destinationId: null,
        imageUrl: null,
        imageCredit: null,
        imageLicense: null,
        imageSourceUrl: null,
        galleryImages: [],
        verifiedPhoto: false,
        photoLabel: 'no verified photo',
      });
      continue;
    }

    let hasFile = false;
    if (matchedDest.imageFile) {
      const rel = matchedDest.imageFile.replace(/^\/+/, '');
      const abs = path.join(ROOT, 'public', rel);
      hasFile = fs.existsSync(abs);
    }

    sanitized.push({
      ...rec,
      destinationId: matchedDest.id,
      destination: rec.destination || `${matchedDest.name}, ${matchedDest.province}`,
      bestSeason: rec.bestSeason || matchedDest.bestSeason,
      imageUrl: hasFile ? matchedDest.imageFile : null,
      imageCredit: hasFile ? matchedDest.imageCredit || 'Wikimedia Commons' : null,
      imageLicense: hasFile ? matchedDest.imageLicense || 'CC BY-SA' : null,
      imageSourceUrl: hasFile ? matchedDest.imageSourceUrl || null : null,
      galleryImages: hasFile ? [matchedDest.imageFile] : [],
      verifiedPhoto: hasFile,
      photoLabel: hasFile ? null : 'no verified photo',
      coordinates: { lat: matchedDest.latitude, lng: matchedDest.longitude },
    });
  }

  return sanitized;
}
