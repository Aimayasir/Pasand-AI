import express from 'express';
import { z } from 'zod';
import {
  loadTravelAgencies,
  saveTravelAgencies,
  sendAgencyLeadEmail,
} from '../services/travelAgencyService.js';
import { recordOutboundClick } from '../services/groceryService.js';

const PHONE_REGEX = /^\+?[0-9\s-]{10,18}$/;

const createLeadSchema = z.object({
  agencyId: z.string().trim().min(1),
  itineraryId: z.string().trim().max(120).optional().default(''),
  destination: z.string().trim().max(120).optional().default(''),
  name: z.string().trim().min(2, 'Name is required').max(80),
  phone: z.string().trim().regex(PHONE_REGEX, 'Valid phone / WhatsApp number is required'),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')).default(''),
  travelers: z.coerce.number().int().min(1).max(50).default(2),
  preferredDates: z.string().trim().max(80).optional().default('Flexible'),
  notes: z.string().trim().max(500).optional().default(''),
  consent: z.literal(true, {
    errorMap: () => ({ message: 'Consent checkbox is required before sharing your details.' }),
  }),
  website_hp: z.string().optional().default(''),
});

const leadStatusSchema = z.object({
  status: z.enum(['new', 'contacted', 'closed']),
});

function hydrateLead(row, agenciesById) {
  let details = {};
  try {
    details = JSON.parse(row.details_json || '{}');
  } catch {
    details = {};
  }
  const agency = agenciesById.get(row.agency_id);
  return {
    id: row.id,
    userId: row.user_id,
    agencyId: row.agency_id,
    agencyName: agency?.name || row.agency_id,
    itineraryId: row.itinerary_id || '',
    details,
    consent: Boolean(row.consent),
    status: row.status,
    createdAt: row.created_at,
  };
}

function userOwnsTravelAgency(db, user, agencyId) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  const rows = db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.industry
       FROM organizations o
       JOIN org_members m ON m.org_id = o.id
       WHERE m.user_id = ? AND m.role IN ('owner', 'admin') AND o.status = 'active'`
    )
    .all(Number(user.id));
  return rows.some(
    (o) =>
      o.industry === 'travel' &&
      (o.slug === agencyId ||
        o.slug.startsWith(`${agencyId}-`) ||
        o.name.toLowerCase().includes(String(agencyId).toLowerCase()))
  );
}

export function createTravelRouter({ getDb, requireAuth, mailer = null }) {
  const router = express.Router();

  router.get('/leads', requireAuth, (req, res) => {
    const db = getDb();
    const agenciesById = new Map(loadTravelAgencies({ includeExamples: true }).map((a) => [a.id, a]));
    const rows = db
      .prepare('SELECT * FROM travel_leads WHERE user_id = ? ORDER BY created_at DESC, id DESC')
      .all(Number(req.user.id));
    return res.json({ leads: rows.map((r) => hydrateLead(r, agenciesById)) });
  });

  router.post('/leads', requireAuth, (req, res) => {
    const parsed = createLeadSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inquiry data.' });
    }
    const data = parsed.data;
    if (data.website_hp && data.website_hp.trim().length > 0) {
      return res.status(400).json({ error: 'Spam check failed.' });
    }

    const db = getDb();
    const todayRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM travel_leads WHERE user_id = ? AND date(created_at) = date('now')")
      .get(Number(req.user.id));
    if ((todayRow?.cnt || 0) >= 3) {
      return res.status(429).json({
        error: 'Daily quote inquiry limit reached (max 3 per day). Please try again tomorrow.',
        code: 'lead_rate_limited',
      });
    }

    const agencies = loadTravelAgencies({ includeExamples: process.env.NODE_ENV !== 'production' });
    const agency = agencies.find((a) => a.id === data.agencyId && a.enabled);
    if (!agency) {
      return res.status(404).json({ error: 'Travel agency not found or unavailable.' });
    }

    const details = {
      destination: data.destination || '',
      name: data.name,
      phone: data.phone,
      email: data.email || '',
      travelers: data.travelers,
      preferredDates: data.preferredDates,
      notes: data.notes,
    };

    const result = db
      .prepare(
        'INSERT INTO travel_leads (user_id, agency_id, itinerary_id, details_json, consent, status) VALUES (?, ?, ?, ?, 1, ?)'
      )
      .run(Number(req.user.id), agency.id, data.itineraryId || '', JSON.stringify(details), 'new');

    const createdRow = db.prepare('SELECT * FROM travel_leads WHERE id = ?').get(result.lastInsertRowid);
    const hydrated = hydrateLead(createdRow, new Map([[agency.id, agency]]));

    sendAgencyLeadEmail({ agency, lead: hydrated }, mailer);
    recordOutboundClick(db, req.user.id, {
      storeId: `agency:quote:${agency.id}`,
      itemName: data.destination || data.itineraryId || 'travel',
    });

    return res.status(201).json({
      lead: hydrated,
      message: `Your inquiry was sent to ${agency.name}.`,
    });
  });

  router.delete('/leads/:id', requireAuth, (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM travel_leads WHERE id = ? AND user_id = ?')
      .run(id, Number(req.user.id));
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Inquiry not found.' });
    }
    return res.json({ deleted: true, id });
  });

  router.post('/notify', requireAuth, (req, res) => {
    const region = String(req.body?.region || '').trim().slice(0, 100);
    if (!region) {
      return res.status(400).json({ error: 'Region is required.' });
    }
    const db = getDb();
    db.prepare('INSERT INTO travel_notify_requests (user_id, region) VALUES (?, ?)').run(
      Number(req.user.id),
      region
    );
    return res.status(201).json({
      ok: true,
      message: `We'll notify you when verified agencies cover ${region}.`,
    });
  });

  router.post('/outbound', requireAuth, (req, res) => {
    const agencyId = String(req.body?.agencyId || '').trim();
    const action = ['view', 'website', 'whatsapp', 'quote'].includes(req.body?.action)
      ? req.body.action
      : 'website';
    const destination = String(req.body?.destination || 'travel').trim();
    if (!agencyId) {
      return res.status(400).json({ error: 'agencyId is required.' });
    }
    const result = recordOutboundClick(getDb(), req.user.id, {
      storeId: `agency:${action}:${agencyId}`,
      itemName: destination,
    });
    return res.json(result);
  });

  // Agency Owner Portal (linked to B2B travel organization)
  router.get('/agency-portal', requireAuth, (req, res) => {
    const db = getDb();
    const agencies = loadTravelAgencies({ includeExamples: true });
    const owned = agencies.filter((a) => userOwnsTravelAgency(db, req.user, a.id));
    const agenciesById = new Map(owned.map((a) => [a.id, a]));
    const ownedIds = owned.map((a) => a.id);
    let leads = [];
    if (ownedIds.length > 0) {
      const placeholders = ownedIds.map(() => '?').join(',');
      const rows = db
        .prepare(`SELECT * FROM travel_leads WHERE agency_id IN (${placeholders}) ORDER BY created_at DESC`)
        .all(...ownedIds);
      leads = rows.map((r) => hydrateLead(r, agenciesById));
    }
    return res.json({ agencies: owned, leads });
  });

  router.put('/agency-portal/:agencyId', requireAuth, (req, res) => {
    const db = getDb();
    const agencyId = String(req.params.agencyId);
    if (!userOwnsTravelAgency(db, req.user, agencyId)) {
      return res.status(403).json({ error: 'Agency owner access required.' });
    }
    const agencies = loadTravelAgencies({ includeExamples: true });
    const idx = agencies.findIndex((a) => a.id === agencyId);
    if (idx === -1) return res.status(404).json({ error: 'Agency not found.' });

    const allowedFields = [
      'name',
      'websiteUrl',
      'whatsappNumber',
      'phone',
      'email',
      'citiesServed',
      'regionsServed',
      'specialties',
      'languages',
      'priceTier',
      'tourismLicenseInfo',
    ];
    const next = { ...agencies[idx] };
    for (const f of allowedFields) {
      if (req.body?.[f] !== undefined) next[f] = req.body[f];
    }
    agencies[idx] = next;
    saveTravelAgencies(agencies);
    return res.json({ agency: next });
  });

  router.patch('/agency-portal/leads/:leadId/status', requireAuth, (req, res) => {
    const parsed = leadStatusSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Status must be new, contacted, or closed.' });
    }
    const db = getDb();
    const leadId = Number(req.params.leadId);
    const row = db.prepare('SELECT * FROM travel_leads WHERE id = ?').get(leadId);
    if (!row) return res.status(404).json({ error: 'Lead not found.' });
    if (!userOwnsTravelAgency(db, req.user, row.agency_id)) {
      return res.status(403).json({ error: 'Agency owner access required.' });
    }
    db.prepare('UPDATE travel_leads SET status = ? WHERE id = ?').run(parsed.data.status, leadId);
    const updated = db.prepare('SELECT * FROM travel_leads WHERE id = ?').get(leadId);
    const agenciesById = new Map(loadTravelAgencies({ includeExamples: true }).map((a) => [a.id, a]));
    return res.json({ lead: hydrateLead(updated, agenciesById) });
  });

  return router;
}
