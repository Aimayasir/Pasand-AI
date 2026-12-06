import express from 'express';
import { z } from 'zod';
import {
  buildUsageCsvReport,
  listAllOrgsWithUsage,
  setApiKeyStatusAdmin,
  setOrgStatusAdmin,
} from '../models/orgModel.js';
import { loadGroceryStores, saveGroceryStores } from '../services/groceryService.js';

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

  return router;
}
