import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const AGENCIES_PATH = path.join(ROOT_DIR, 'data', 'travel_agencies.json');

export function loadTravelAgencies({ includeExamples = process.env.NODE_ENV !== 'production' } = {}) {
  if (!fs.existsSync(AGENCIES_PATH)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(AGENCIES_PATH, 'utf8'));
    const list = Array.isArray(raw?.agencies) ? raw.agencies : [];
    return list.filter((a) => {
      if (!a || !a.id) return false;
      if (!includeExamples && a.exampleOnly) return false;
      return true;
    });
  } catch {
    return [];
  }
}

export function saveTravelAgencies(agencies = []) {
  const existing = fs.existsSync(AGENCIES_PATH)
    ? JSON.parse(fs.readFileSync(AGENCIES_PATH, 'utf8'))
    : {};
  const payload = {
    _todo:
      existing._todo ||
      'TODO: Replace exampleOnly entries with real, manually verified Pakistani travel agencies before production launch.',
    agencies,
  };
  fs.writeFileSync(AGENCIES_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return agencies;
}

function normalizeBudgetTier(budget = '') {
  const s = String(budget || '').toLowerCase();
  if (s.includes('luxury') || s.includes('high') || s.includes('premium')) return 'luxury';
  if (s.includes('budget') || s.includes('low') || s.includes('economy')) return 'budget';
  if (s.includes('moderate') || s.includes('mid')) return 'moderate';
  return '';
}

function normalizePhoneForWa(phone = '') {
  let digits = String(phone || '').replace(/[^\d]/g, '');
  if (digits.startsWith('03') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  }
  return digits;
}

export function buildAgencyWhatsappMessage({
  destination = '',
  days = '3-5 days',
  budgetTier = 'Moderate',
  travelers = 2,
  preferredMonth = 'Flexible',
  specialRequests = 'None',
  language = 'en',
} = {}) {
  if (language === 'ur') {
    return `السلام علیکم! میں Pasand AI کے ذریعے ${destination} کے سفر کے لیے کوٹیشن چاہتا/چاہتی ہوں:\n• مدت: ${days}\n• بجٹ: ${budgetTier}\n• مسافر: ${travelers}\n• متوقع مہینہ: ${preferredMonth}\n• خاص درخواست: ${specialRequests}`;
  }
  if (language === 'hinglish') {
    return `Salam! Main Pasand AI ke zariye ${destination} trip ka quote lena chahta/chahti hoon:\n• Days: ${days}\n• Budget: ${budgetTier}\n• Travelers: ${travelers}\n• Preferred month: ${preferredMonth}\n• Special requests: ${specialRequests}`;
  }
  return `Hello! I found you on Pasand AI and would like a quote for ${destination}:\n• Trip length: ${days}\n• Budget tier: ${budgetTier}\n• Travelers: ${travelers}\n• Preferred month: ${preferredMonth}\n• Special requests: ${specialRequests}`;
}

export function buildAgencyWhatsappUrl(whatsappNumber, message) {
  const clean = normalizePhoneForWa(whatsappNumber);
  if (!clean) return null;
  return `https://wa.me/${clean}?text=${encodeURIComponent(String(message || ''))}`;
}

export function matchAgenciesForItinerary(
  itinerary = {},
  preferences = {},
  {
    agencies = loadTravelAgencies(),
    limit = 3,
    language = 'en',
  } = {}
) {
  const destHaystack = `${itinerary.destination || ''} ${itinerary.title || ''} ${itinerary.province || ''} ${itinerary.region || ''} ${preferences?.destinationType || ''} ${preferences?.region || ''}`
    .toLowerCase()
    .trim();

  if (!destHaystack) return [];

  const targetBudget = normalizeBudgetTier(preferences?.budget || '');
  const styleText = `${preferences?.travelStyle || ''} ${preferences?.interests || ''}`.toLowerCase();

  const matched = [];
  for (const agency of agencies) {
    if (!agency || !agency.enabled) continue;

    const regions = (agency.regionsServed || []).map((r) => String(r).toLowerCase());
    const regionHits = regions.filter((reg) => {
      if (destHaystack.includes(reg)) return true;
      const parts = reg.split(/[\s,-]+/).filter((w) => w.length >= 4);
      return parts.some((p) => destHaystack.includes(p));
    });

    // Strict region match: if no region matches, never return random agencies
    if (regionHits.length === 0) continue;

    let score = regionHits.length * 3;
    if (agency.verificationStatus === 'verified') score += 20;
    if (agency.sponsored) score += 4;
    if (targetBudget && agency.priceTier === targetBudget) score += 3;

    const specs = (agency.specialties || []).map((s) => String(s).toLowerCase());
    for (const sp of specs) {
      if (styleText.includes(sp)) score += 2;
    }

    matched.push({ agency, score });
  }

  matched.sort((a, b) => b.score - a.score);

  const daysCount = Array.isArray(itinerary.days) && itinerary.days.length > 0
    ? `${itinerary.days.length} days`
    : preferences?.days || '3-5 days';
  const budgetLabel = preferences?.budget || targetBudget || 'Moderate';
  const defaultMsg = buildAgencyWhatsappMessage({
    destination: itinerary.destination || itinerary.title || 'Pakistan',
    days: daysCount,
    budgetTier: budgetLabel,
    travelers: 2,
    preferredMonth: itinerary.bestSeason || 'Flexible',
    specialRequests: 'None',
    language,
  });

  return matched.slice(0, limit).map(({ agency }) => ({
    id: agency.id,
    name: agency.name,
    logoFile: agency.logoFile || null,
    websiteUrl: agency.websiteUrl || null,
    whatsappNumber: agency.whatsappNumber || null,
    whatsappUrl: buildAgencyWhatsappUrl(agency.whatsappNumber, defaultMsg),
    defaultWhatsappMessage: defaultMsg,
    specialties: agency.specialties || [],
    priceTier: agency.priceTier || 'moderate',
    verificationStatus: agency.verificationStatus || 'unverified',
    tourismLicenseInfo: agency.tourismLicenseInfo || '',
    sponsored: Boolean(agency.sponsored),
    citiesServed: agency.citiesServed || [],
    regionsServed: agency.regionsServed || [],
  }));
}

export function attachVerifiedAgencies(recommendations = [], preferences = {}, opts = {}) {
  if (!Array.isArray(recommendations)) return [];
  const agencies = opts.agencies || loadTravelAgencies({ includeExamples: opts.includeExamples });

  return recommendations.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    // Strip any model-invented agency data/URLs
    const {
      agencies: _a1,
      agencyLinks: _a2,
      agencyName: _a3,
      agencyPhone: _a4,
      agencyUrl: _a5,
      whatsappUrl: _a6,
      ...clean
    } = raw;

    const matchedAgencies = matchAgenciesForItinerary(clean, preferences, {
      agencies,
      limit: 3,
      language: opts.language || 'en',
    });

    return {
      ...clean,
      agencies: matchedAgencies,
    };
  });
}

export function sendAgencyLeadEmail({ agency, lead }, mailer = null) {
  const payload = {
    to: agency?.email || 'unlisted@pasand.ai',
    subject: `[Pasand AI] New Travel Quote Inquiry for ${agency?.name || lead.agencyId}`,
    text: `New inquiry from ${lead.details?.name || 'Traveler'} (${lead.details?.phone || ''}) for ${lead.details?.destination || lead.itineraryId || 'Pakistan trip'}.`,
  };
  if (typeof mailer === 'function') {
    return mailer(payload);
  }
  console.log(JSON.stringify({ event: 'agency_lead_email_mock', ...payload }));
  return { delivered: true, mocked: true, payload };
}
