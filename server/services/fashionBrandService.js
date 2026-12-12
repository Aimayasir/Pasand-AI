import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFashionCatalog } from '../rag/fashion.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const BRANDS_PATH = path.join(ROOT_DIR, 'data', 'fashion_brands.json');
const PRODUCTS_PATH = path.join(ROOT_DIR, 'data', 'brand_products.json');

export function allowUnverifiedBrandLinks() {
  const envVal = process.env.ALLOW_UNVERIFIED_BRAND_LINKS;
  if (envVal !== undefined && envVal !== '') {
    return String(envVal).toLowerCase() === 'true';
  }
  return process.env.NODE_ENV !== 'production';
}

export function loadFashionBrands() {
  if (!fs.existsSync(BRANDS_PATH)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(BRANDS_PATH, 'utf8'));
    return Array.isArray(raw?.brands) ? raw.brands : [];
  } catch {
    return [];
  }
}

export function saveFashionBrands(brands = []) {
  const existing = fs.existsSync(BRANDS_PATH)
    ? JSON.parse(fs.readFileSync(BRANDS_PATH, 'utf8'))
    : {};
  const next = {
    _todo:
      existing._todo ||
      'TODO: Manually verify every websiteUrl, searchUrlTemplate, and categoryUrls entry before setting verified=true.',
    brands,
  };
  fs.writeFileSync(BRANDS_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return brands;
}

export function loadBrandProducts() {
  if (!fs.existsSync(PRODUCTS_PATH)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(PRODUCTS_PATH, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveBrandProducts(products = []) {
  fs.writeFileSync(PRODUCTS_PATH, JSON.stringify(products, null, 2) + '\n', 'utf8');
  return products;
}

function mapBudgetToPriceTier(budget = '') {
  const s = String(budget || '').toLowerCase();
  if (s.includes('luxury')) return 'luxury';
  if (s.includes('premium') || s.includes('designer')) return 'premium';
  if (s.includes('budget') || s.includes('low')) return 'budget';
  if (s.includes('mid')) return 'mid';
  return '';
}

function inferCategoriesFromText(text = '') {
  const s = String(text || '').toLowerCase();
  const cats = new Set();
  if (/(khussa|chappal|sandal|heel|shoe|footwear|jooti)/.test(s)) cats.add('footwear');
  if (/(bridal|lehenga|baraat|walima|peshwaz)/.test(s)) cats.add('bridal');
  if (/(sherwani)/.test(s)) cats.add('sherwani');
  if (/(waistcoat|waskat|prince coat)/.test(s)) cats.add('waistcoat');
  if (/(kurta|kurti)/.test(s)) cats.add('kurta');
  if (/(shalwar kameez|kameez)/.test(s)) cats.add('shalwar kameez');
  if (/(dupatta|shawl|chadar)/.test(s)) cats.add('dupatta/shawl');
  if (/(formal|festive|eid|mehndi|wedding|party|gharara|saree|velvet|jamawar)/.test(s)) cats.add('formal/festive');
  if (/(unstitched|lawn|khaddar|cambric|karandi)/.test(s)) cats.add('unstitched');
  if (/(pret|ready to wear|coord|tunic|fusion|office)/.test(s)) cats.add('pret');
  if (/(casual|hoodie|denim|t-shirt|everyday)/.test(s)) cats.add('casual');
  if (/(bag|satchel|cap|pakol|turban|kulla|jewelry|scarf|muffler|accessory)/.test(s)) cats.add('accessories');
  if (cats.size === 0) {
    cats.add('pret');
    cats.add('casual');
  }
  return cats;
}

export function buildBrandSearchQuery(outfit = {}, catalogItem = null, preferences = {}) {
  const parts = [];
  const gender = String(outfit.gender || catalogItem?.gender || '').toLowerCase();
  if (gender === 'female' || gender === 'women') parts.push('women');
  else if (gender === 'male' || gender === 'men') parts.push('men');

  if (catalogItem) {
    if (Array.isArray(catalogItem.colors) && catalogItem.colors[0]) {
      parts.push(String(catalogItem.colors[0]));
    }
    if (catalogItem.fabric) {
      parts.push(String(catalogItem.fabric).split('&')[0].trim());
    }
    if (catalogItem.category) {
      parts.push(String(catalogItem.category));
    }
    if (catalogItem.name) {
      parts.push(String(catalogItem.name));
    }
  } else {
    if (Array.isArray(outfit.colorPalette) && outfit.colorPalette[0]) {
      parts.push(String(outfit.colorPalette[0]));
    }
    if (outfit.title) {
      parts.push(String(outfit.title));
    }
    if (preferences.style) {
      parts.push(String(preferences.style).split('/')[0].trim());
    }
  }

  const deduped = [];
  const seen = new Set();
  for (const token of parts.join(' ').trim().split(/\s+/)) {
    const clean = token.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    deduped.push(clean);
  }
  return deduped.slice(0, 6).join(' ') || 'pakistani outfit';
}

export function buildBrandUrl(brand, query) {
  const encoded = encodeURIComponent(String(query || '').trim());
  const useAffiliate = Boolean(brand.affiliateUrlTemplate && brand.affiliateUrlTemplate.includes('{query}'));
  const tpl = useAffiliate ? brand.affiliateUrlTemplate : brand.searchUrlTemplate;
  if (!tpl || !tpl.includes('{query}')) {
    return { url: brand.websiteUrl || '', isAffiliate: false };
  }
  return {
    url: tpl.replace(/\{query\}/g, encoded),
    isAffiliate: useAffiliate,
  };
}

export function getBrandLinksForOutfit(
  outfit = {},
  {
    catalogById = null,
    preferences = {},
    brands = loadFashionBrands(),
    products = loadBrandProducts(),
    allowUnverified = allowUnverifiedBrandLinks(),
    limit = 5,
  } = {}
) {
  const catMap = catalogById || new Map(loadFashionCatalog().map((c) => [c.id, c]));
  const catalogIds = Array.isArray(outfit.catalogItemIds) ? outfit.catalogItemIds : [];
  const primaryItem = catalogIds.map((id) => catMap.get(id)).find(Boolean) || null;
  const query = buildBrandSearchQuery(outfit, primaryItem, preferences);

  const outfitGender = String(outfit.gender || primaryItem?.gender || 'unisex').toLowerCase();
  const targetGenders =
    outfitGender === 'female' || outfitGender === 'women'
      ? ['women']
      : outfitGender === 'male' || outfitGender === 'men'
        ? ['men']
        : ['women', 'men'];

  const textForCats = [
    outfit.title,
    primaryItem?.name,
    primaryItem?.category,
    ...(primaryItem?.tags || []),
    ...(primaryItem?.occasion || []),
    preferences?.occasion,
    preferences?.style,
  ]
    .filter(Boolean)
    .join(' ');
  const wantedCats = inferCategoriesFromText(textForCats);
  const preferredSet = new Set(
    (Array.isArray(preferences?.preferredBrands) ? preferences.preferredBrands : []).map((b) =>
      String(b).toLowerCase()
    )
  );
  const targetTier = mapBudgetToPriceTier(preferences?.budget || primaryItem?.budgetLevel || '');

  const approvedProducts = products.filter(
    (p) => p && p.status === 'approved' && catalogIds.includes(p.catalogItemId) && p.productUrl
  );

  const eligible = brands.filter((b) => {
    if (!b || !b.enabled) return false;
    if (!b.verified && !allowUnverified) return false;
    const gServed = (b.gendersServed || []).map((g) => g.toLowerCase());
    return targetGenders.some((tg) => gServed.includes(tg));
  });

  const scored = eligible.map((b) => {
    let score = 1;
    if (preferredSet.has(String(b.id).toLowerCase()) || preferredSet.has(String(b.name).toLowerCase())) {
      score += 10;
    }
    const bCats = (b.categoriesServed || []).map((c) => c.toLowerCase());
    for (const wc of wantedCats) {
      if (bCats.includes(wc)) score += 4;
    }
    if (targetTier && b.priceTier === targetTier) {
      score += 3;
    } else if (targetTier === 'mid' && b.priceTier === 'budget') {
      score += 1;
    }
    const exactProd = approvedProducts.find((p) => p.brandId === b.id);
    if (exactProd) score += 8;
    return { brand: b, score, exactProd };
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map(({ brand, exactProd }) => {
    if (exactProd) {
      return {
        brandId: brand.id,
        brandName: brand.name,
        label: `View this item at ${brand.name}`,
        url: exactProd.productUrl,
        priceTier: brand.priceTier,
        priceRange: exactProd.priceRange || null,
        isAffiliate: Boolean(brand.affiliateUrlTemplate),
        isExactProduct: true,
        verified: Boolean(brand.verified),
      };
    }
    const { url, isAffiliate } = buildBrandUrl(brand, query);
    return {
      brandId: brand.id,
      brandName: brand.name,
      label: `Find at ${brand.name}`,
      url,
      priceTier: brand.priceTier,
      priceRange: null,
      isAffiliate,
      isExactProduct: false,
      verified: Boolean(brand.verified),
    };
  });
}

export function attachVerifiedBrandLinks(recommendations = [], preferences = {}, opts = {}) {
  if (!Array.isArray(recommendations)) return [];
  const catalog = loadFashionCatalog();
  const catalogById = new Map(catalog.map((c) => [c.id, c]));
  const brands = opts.brands || loadFashionBrands();
  const products = opts.products || loadBrandProducts();
  const allowUnverified =
    opts.allowUnverified !== undefined ? opts.allowUnverified : allowUnverifiedBrandLinks();

  return recommendations.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    // Strip any model-invented URL fields
    const {
      url: _u1,
      productUrl: _u2,
      brandUrl: _u3,
      buyUrl: _u4,
      shoppingLinks: _u5,
      brandLinks: _u6,
      ...outfit
    } = raw;

    const brandLinks = getBrandLinksForOutfit(outfit, {
      catalogById,
      preferences,
      brands,
      products,
      allowUnverified,
      limit: 5,
    });

    const cleanPieces = Array.isArray(outfit.pieces)
      ? outfit.pieces.map((p) => {
          if (typeof p === 'string') return p;
          if (!p || typeof p !== 'object') return p;
          const { url: _pu1, productUrl: _pu2, buyUrl: _pu3, brandLinks: _pbl, ...restPiece } = p;
          const pieceLinks = getBrandLinksForOutfit(
            {
              title: restPiece.item || outfit.title,
              gender: outfit.gender,
              catalogItemIds: outfit.catalogItemIds,
            },
            {
              catalogById,
              preferences,
              brands,
              products,
              allowUnverified,
              limit: 2,
            }
          );
          return { ...restPiece, brandLinks: pieceLinks };
        })
      : outfit.pieces;

    return {
      ...outfit,
      pieces: cleanPieces,
      brandLinks,
      whereToShop: brandLinks.map((bl) => bl.brandName),
    };
  });
}
