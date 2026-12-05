import express from 'express';
import { z } from 'zod';
import {
  B2B_PLANS,
  addOrgMemberByEmail,
  createApiKey,
  createOrganization,
  deleteCatalogItem,
  getOrgByIdForUser,
  getOrgUsageStats,
  getUserOrganizations,
  insertCatalogItems,
  listApiKeys,
  listAuditLogs,
  listCatalogItems,
  listOrgMembers,
  removeOrgMember,
  revokeApiKey,
  rotateApiKey,
  updateOrgSettings,
} from '../models/orgModel.js';
import { embedCatalogItems, parseCatalogUpload } from '../services/orgCatalogService.js';

const createOrgSchema = z.object({
  name: z.string().min(2, 'Organization name must be at least 2 characters.').max(80),
  industry: z.enum(['recipes', 'fashion', 'travel']).default('recipes'),
  planId: z.enum(['starter', 'business', 'enterprise']).default('starter'),
});

const updateSettingsSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  industry: z.enum(['recipes', 'fashion', 'travel']).optional(),
  planId: z.enum(['starter', 'business', 'enterprise']).optional(),
  allowedDomains: z.array(z.string().max(120)).max(20).optional(),
  fallbackToPublic: z.boolean().optional(),
  widgetConfig: z
    .object({
      primaryColor: z.string().max(20).optional(),
      logoUrl: z.string().max(300).optional(),
      language: z.enum(['en', 'ur', 'hinglish']).optional(),
      category: z.enum(['recipes', 'fashion', 'travel']).optional(),
      title: z.string().max(60).optional(),
    })
    .optional(),
});

const createKeySchema = z.object({
  name: z.string().min(1, 'Key name is required.').max(60),
});

const memberSchema = z.object({
  email: z.string().email('Valid email is required.'),
  role: z.enum(['admin', 'viewer']).default('viewer'),
});

const catalogSchema = z.object({
  format: z.enum(['json', 'csv']).default('json'),
  raw: z.union([z.string().min(1), z.array(z.any())]),
});

function requireOrgAccess(getDb, allowedRoles = ['owner', 'admin', 'viewer']) {
  return (req, res, next) => {
    const db = getDb();
    const org = getOrgByIdForUser(db, req.params.orgId, req.user.id);
    if (!org) {
      return res.status(404).json({ error: 'Organization not found or access denied.' });
    }
    if (!allowedRoles.includes(org.memberRole)) {
      return res.status(403).json({ error: 'Insufficient organization permissions.' });
    }
    req.org = org;
    return next();
  };
}

export function createB2bRouter({ getDb, requireAuth, deps = {} }) {
  const router = express.Router();

  router.get('/plans', (_req, res) => {
    return res.json({ plans: Object.values(B2B_PLANS) });
  });

  router.use(requireAuth);

  router.get('/orgs', (req, res) => {
    const db = getDb();
    return res.json({ orgs: getUserOrganizations(db, req.user.id) });
  });

  router.post('/orgs', (req, res) => {
    const parsed = createOrgSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid organization details.' });
    }
    const db = getDb();
    const org = createOrganization(db, {
      userId: req.user.id,
      ...parsed.data,
    });
    return res.status(201).json({ org });
  });

  router.get('/orgs/:orgId/overview', requireOrgAccess(getDb), (req, res) => {
    const db = getDb();
    const { status = '', date = '' } = req.query || {};
    const stats = getOrgUsageStats(db, req.org.id, { status, date });
    const keys = listApiKeys(db, req.org.id);
    const members = listOrgMembers(db, req.org.id);
    const catalog = listCatalogItems(db, req.org.id);
    const auditLogs = listAuditLogs(db, req.org.id);

    return res.json({
      org: req.org,
      stats,
      keys,
      members,
      catalogCount: catalog.length,
      auditLogs,
    });
  });

  router.put(
    '/orgs/:orgId/settings',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const parsed = updateSettingsSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
      }
      const db = getDb();
      const updated = updateOrgSettings(db, req.org.id, req.user.id, parsed.data);
      return res.json({ org: updated });
    }
  );

  // API Keys
  router.get('/orgs/:orgId/keys', requireOrgAccess(getDb), (req, res) => {
    return res.json({ keys: listApiKeys(getDb(), req.org.id) });
  });

  router.post(
    '/orgs/:orgId/keys',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const parsed = createKeySchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Key name required.' });
      }
      const created = createApiKey(getDb(), {
        orgId: req.org.id,
        userId: req.user.id,
        name: parsed.data.name,
      });
      return res.status(201).json(created);
    }
  );

  router.post(
    '/orgs/:orgId/keys/:keyId/rotate',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const rotated = rotateApiKey(getDb(), req.org.id, req.params.keyId, req.user.id);
      if (!rotated) {
        return res.status(404).json({ error: 'API key not found.' });
      }
      return res.json(rotated);
    }
  );

  router.delete(
    '/orgs/:orgId/keys/:keyId',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const ok = revokeApiKey(getDb(), req.org.id, req.params.keyId, req.user.id);
      if (!ok) return res.status(404).json({ error: 'API key not found.' });
      return res.json({ ok: true, keys: listApiKeys(getDb(), req.org.id) });
    }
  );

  // Catalog Manager (BYO Catalog)
  router.get('/orgs/:orgId/catalog', requireOrgAccess(getDb), (req, res) => {
    const items = listCatalogItems(getDb(), req.org.id);
    return res.json({ items });
  });

  router.post(
    '/orgs/:orgId/catalog/preview',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const parsed = catalogSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Provide format (json|csv) and raw catalog content.' });
      }
      try {
        const result = parseCatalogUpload(parsed.data.raw, parsed.data.format);
        return res.json({
          preview: result.preview,
          totalValid: result.items.length,
          errors: result.errors,
        });
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
    }
  );

  router.post(
    '/orgs/:orgId/catalog/import',
    requireOrgAccess(getDb, ['owner', 'admin']),
    async (req, res) => {
      const parsed = catalogSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Provide format (json|csv) and raw catalog content.' });
      }
      try {
        const db = getDb();
        const result = parseCatalogUpload(parsed.data.raw, parsed.data.format);
        if (result.items.length === 0) {
          return res.status(400).json({ error: 'No valid catalog items found.', errors: result.errors });
        }

        const existingCount = listCatalogItems(db, req.org.id).length;
        const maxItems = req.org.plan?.maxCatalogItems || 250;
        if (existingCount + result.items.length > maxItems) {
          return res.status(403).json({
            error: `Catalog limit exceeded (${existingCount + result.items.length}/${maxItems} on ${req.org.plan?.name} plan).`,
          });
        }

        const embedded = await embedCatalogItems(result.items, deps.embedText);
        const items = insertCatalogItems(db, req.org.id, req.user.id, embedded);
        return res.status(201).json({
          importedCount: embedded.length,
          errors: result.errors,
          items,
        });
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
    }
  );

  router.delete(
    '/orgs/:orgId/catalog/:itemId',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const ok = deleteCatalogItem(getDb(), req.org.id, req.params.itemId);
      if (!ok) return res.status(404).json({ error: 'Catalog item not found.' });
      return res.json({ ok: true });
    }
  );

  // Team members
  router.post(
    '/orgs/:orgId/members',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const parsed = memberSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid member details.' });
      }
      const out = addOrgMemberByEmail(getDb(), req.org.id, {
        ...parsed.data,
        addedByUserId: req.user.id,
      });
      if (out.error) return res.status(404).json({ error: out.error });
      return res.status(201).json(out);
    }
  );

  router.delete(
    '/orgs/:orgId/members/:memberId',
    requireOrgAccess(getDb, ['owner', 'admin']),
    (req, res) => {
      const out = removeOrgMember(getDb(), req.org.id, req.params.memberId, req.user.id);
      if (out.error) return res.status(400).json({ error: out.error });
      return res.json(out);
    }
  );

  return router;
}
