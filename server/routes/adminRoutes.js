import express from 'express';
import { z } from 'zod';
import {
  buildUsageCsvReport,
  listAllOrgsWithUsage,
  setApiKeyStatusAdmin,
  setOrgStatusAdmin,
} from '../models/orgModel.js';
import { loadGroceryStores, saveGroceryStores } from '../services/groceryService.js';
import {
  loadBrandProducts,
  loadFashionBrands,
  saveBrandProducts,
  saveFashionBrands,
} from '../services/fashionBrandService.js';

function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Super-admin access required.' });
  }
  return next();
}

const statusSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

const keyStatusSchema = z.object({
  status: z.enum(['active', 'revoked']),
});

function isValidHttpsTemplate(tpl, requireQuery = true) {
  if (!tpl) return !requireQuery;
  try {
    const u = new URL(String(tpl).replace(/\{query\}/g, 'test'));
    return u.protocol === 'https:' && (!requireQuery || String(tpl).includes('{query}'));
  } catch {
    return false;
  }
}

const storeUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  websiteUrl: z.string().trim().refine((v) => isValidHttpsTemplate(v, false), 'websiteUrl must be https').optional(),
  searchUrlTemplate: z.string().trim().refine((v) => isValidHttpsTemplate(v, true), 'searchUrlTemplate must be https and include {query}').optional(),
  affiliateUrlTemplate: z.string().trim().refine((v) => !v || isValidHttpsTemplate(v, true), 'affiliateUrlTemplate must be empty or https with {query}').optional(),
  cities: z.array(z.string().trim().min(1)).max(20).optional(),
});

export function createAdminRouter({ getDb, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.use(requireSuperAdmin);

  router.get('/orgs', (_req, res) => {
    const orgs = listAllOrgsWithUsage(getDb());
    return res.json({ orgs });
  });

  router.patch('/orgs/:orgId/status', (req, res) => {
    const parsed = statusSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'status must be active or suspended.' });
    }
    const ok = setOrgStatusAdmin(getDb(), req.params.orgId, parsed.data.status, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Organization not found.' });
    return res.json({ ok: true, orgs: listAllOrgsWithUsage(getDb()) });
  });

  router.patch('/keys/:keyId/status', (req, res) => {
    const parsed = keyStatusSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'status must be active or revoked.' });
    }
    const ok = setApiKeyStatusAdmin(getDb(), req.params.keyId, parsed.data.status, req.user.id);
    if (!ok) return res.status(404).json({ error: 'API key not found.' });
    return res.json({ ok: true, orgs: listAllOrgsWithUsage(getDb()) });
  });

  router.get('/usage/export', (_req, res) => {
    const csv = buildUsageCsvReport(getDb());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pasand-ai-b2b-usage.csv"');
    return res.send(csv);
  });

  router.get('/stores', (_req, res) => {
    return res.json({ stores: loadGroceryStores() });
  });

  router.put('/stores/:id', (req, res) => {
    const parsed = storeUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid store update.' });
    }
    const stores = loadGroceryStores();
    const idx = stores.findIndex((s) => s.id === String(req.params.id));
    if (idx === -1) {
      return res.status(404).json({ error: 'Store not found.' });
    }
    stores[idx] = { ...stores[idx], ...parsed.data };
    saveGroceryStores(stores);
    return res.json({ store: stores[idx], stores });
  });

  router.get('/brands', (_req, res) => {
    return res.json({
      brands: loadFashionBrands(),
      products: loadBrandProducts(),
    });
  });

  const brandUpdateSchema = z.object({
    name: z.string().trim().min(1).optional(),
    enabled: z.boolean().optional(),
    verified: z.boolean().optional(),
    priceTier: z.enum(['budget', 'mid', 'premium', 'luxury']).optional(),
    websiteUrl: z.string().trim().refine((v) => isValidHttpsTemplate(v, false), 'websiteUrl must be https').optional(),
    searchUrlTemplate: z.string().trim().refine((v) => isValidHttpsTemplate(v, true), 'searchUrlTemplate must be https and include {query}').optional(),
    affiliateUrlTemplate: z.string().trim().refine((v) => !v || isValidHttpsTemplate(v, true), 'affiliateUrlTemplate must be empty or https with {query}').optional(),
    notes: z.string().trim().optional(),
  });

  router.patch('/brands/:brandId', (req, res) => {
    const parsed = brandUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brand update.' });
    }
    const brands = loadFashionBrands();
    const idx = brands.findIndex((b) => b.id === String(req.params.brandId));
    if (idx === -1) return res.status(404).json({ error: 'Brand not found.' });
    brands[idx] = { ...brands[idx], ...parsed.data };
    saveFashionBrands(brands);
    return res.json({ brand: brands[idx], brands });
  });

  const newBrandSchema = z.object({
    id: z.string().trim().min(2).regex(/^[a-z0-9-]+$/),
    name: z.string().trim().min(1),
    gendersServed: z.array(z.enum(['women', 'men', 'kids'])).min(1),
    categoriesServed: z.array(z.string().trim().min(1)).min(1),
    priceTier: z.enum(['budget', 'mid', 'premium', 'luxury']),
    websiteUrl: z.string().trim().refine((v) => isValidHttpsTemplate(v, false), 'websiteUrl must be https'),
    searchUrlTemplate: z.string().trim().refine((v) => isValidHttpsTemplate(v, true), 'searchUrlTemplate must be https and include {query}'),
    affiliateUrlTemplate: z.string().trim().optional().default(''),
    enabled: z.boolean().optional().default(true),
    verified: z.boolean().optional().default(false),
    notes: z.string().trim().optional().default(''),
  });

  router.post('/brands', (req, res) => {
    const parsed = newBrandSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brand payload.' });
    }
    const brands = loadFashionBrands();
    if (brands.some((b) => b.id === parsed.data.id)) {
      return res.status(409).json({ error: 'Brand ID already exists.' });
    }
    brands.push({ ...parsed.data, categoryUrls: {} });
    saveFashionBrands(brands);
    return res.status(201).json({ brand: brands[brands.length - 1], brands });
  });

  const brandProductSchema = z.object({
    id: z.string().trim().min(1).optional(),
    brandId: z.string().trim().min(1),
    catalogItemId: z.string().trim().min(1),
    title: z.string().trim().min(1),
    productUrl: z.string().trim().refine((v) => isValidHttpsTemplate(v, false), 'productUrl must be https'),
    imageFile: z.string().trim().optional().default(''),
    priceRange: z.string().trim().optional().default(''),
    status: z.enum(['needs_review', 'approved', 'rejected']).optional().default('approved'),
  });

  router.post('/brand-products', (req, res) => {
    const parsed = brandProductSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product payload.' });
    }
    const products = loadBrandProducts();
    const id = parsed.data.id || `prod-${Date.now()}`;
    const entry = { ...parsed.data, id };
    const idx = products.findIndex((p) => p.id === id);
    if (idx >= 0) products[idx] = entry;
    else products.push(entry);
    saveBrandProducts(products);
    return res.status(201).json({ product: entry, products });
  });

  router.delete('/brand-products/:productId', (req, res) => {
    const products = loadBrandProducts();
    const next = products.filter((p) => p.id !== String(req.params.productId));
    saveBrandProducts(next);
    return res.json({ products: next });
  });

  return router;
}
