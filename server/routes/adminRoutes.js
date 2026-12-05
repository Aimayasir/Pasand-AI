import express from 'express';
import { z } from 'zod';
import {
  buildUsageCsvReport,
  listAllOrgsWithUsage,
  setApiKeyStatusAdmin,
  setOrgStatusAdmin,
} from '../models/orgModel.js';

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
    res.setHeader('Content-Disposition', 'attachment; filename="pakrecommend-b2b-usage.csv"');
    return res.send(csv);
  });

  return router;
}
