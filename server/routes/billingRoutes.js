import express from 'express';
import { z } from 'zod';
import {
  activateSubscription,
  addFamilyProfile,
  cancelSubscription,
  deleteFamilyProfile,
  getUserPlanAndUsage,
  listFamilyProfiles,
  listPlans,
} from '../models/subscriptionModel.js';
import { processCheckout } from '../services/paymentProvider.js';
import { requireFamilyProfileQuota } from '../middleware/usageLimits.js';

const checkoutSchema = z.object({
  planId: z.enum(['free', 'premium']).default('premium'),
  provider: z.enum(['mock', 'jazzcash', 'easypaisa']).default('mock'),
});

const familyProfileSchema = z.object({
  name: z.string().min(1, 'Member name is required.').max(60),
  diet: z.string().max(60).optional(),
  allergies: z.array(z.string().max(40)).max(15).optional(),
  spiceLevel: z.enum(['Mild', 'Medium', 'Hot']).optional(),
});

export function createBillingRouter({ getDb, requireAuth }) {
  const router = express.Router();

  // Public list of available plans
  router.get('/plans', (_req, res) => {
    const db = getDb();
    return res.json({ plans: listPlans(db) });
  });

  router.get('/status', requireAuth, (req, res) => {
    const db = getDb();
    const status = getUserPlanAndUsage(db, req.user.id);
    const familyProfiles = listFamilyProfiles(db, req.user.id);
    return res.json({ ...status, familyProfiles });
  });

  router.post('/checkout', requireAuth, async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid checkout request.' });
    }

    const db = getDb();
    const { planId, provider } = parsed.data;
    const plans = listPlans(db);
    const selectedPlan = plans.find((p) => p.id === planId);
    if (!selectedPlan) {
      return res.status(404).json({ error: 'Plan not found.' });
    }

    if (planId === 'free') {
      const updated = cancelSubscription(db, req.user.id);
      return res.json({
        status: 'active',
        message: 'Switched to Free plan.',
        ...updated,
      });
    }

    const checkoutRes = await processCheckout({
      provider,
      planId,
      amountPkr: selectedPlan.pricePkr,
      userEmail: req.user.email,
    });

    if (checkoutRes.status === 'active') {
      const updated = activateSubscription(db, req.user.id, {
        planId,
        provider: checkoutRes.provider,
        providerRef: checkoutRes.providerRef,
      });
      return res.json({
        ...checkoutRes,
        ...updated,
      });
    }

    return res.status(202).json(checkoutRes);
  });

  router.post('/cancel', requireAuth, (req, res) => {
    const db = getDb();
    const updated = cancelSubscription(db, req.user.id);
    return res.json({
      message: 'Subscription cancelled. You are now on the Free plan.',
      ...updated,
    });
  });

  router.get('/family-profiles', requireAuth, (req, res) => {
    const db = getDb();
    return res.json({ familyProfiles: listFamilyProfiles(db, req.user.id) });
  });

  router.post('/family-profiles', requireAuth, requireFamilyProfileQuota(getDb), (req, res) => {
    const parsed = familyProfileSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid family member details.',
      });
    }

    const db = getDb();
    const created = addFamilyProfile(db, req.user.id, parsed.data);
    return res.status(201).json({
      familyProfile: created,
      familyProfiles: listFamilyProfiles(db, req.user.id),
    });
  });

  router.delete('/family-profiles/:id', requireAuth, (req, res) => {
    const db = getDb();
    const ok = deleteFamilyProfile(db, req.user.id, req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Family profile not found.' });
    }
    return res.json({ ok: true, familyProfiles: listFamilyProfiles(db, req.user.id) });
  });

  return router;
}
