import express from 'express';
import { z } from 'zod';
import {
  getReferralStats,
  registerReferral,
  tryQualifyAndRewardReferral,
} from '../services/referralService.js';

const applyCodeSchema = z.object({
  code: z.string().trim().min(4).max(24),
});

export function createReferralRouter({ getDb, requireAuth, referralRateLimiter }) {
  const router = express.Router();
  router.use(requireAuth);
  if (referralRateLimiter) router.use(referralRateLimiter);

  router.get('/', (req, res) => {
    const db = getDb();
    const stats = getReferralStats(db, req.user.id);
    return res.json(stats);
  });

  router.post('/apply', (req, res) => {
    const parsed = applyCodeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please provide a valid referral code.' });
    }
    const db = getDb();
    const result = registerReferral(db, {
      referredUserId: req.user.id,
      code: parsed.data.code,
      signupIp: req.ip || '',
    });
    if (!result.ok) {
      const msgMap = {
        self_referral_blocked: 'You cannot use your own referral code.',
        invalid_code: 'Referral code not found.',
        already_referred: 'A referral code has already been applied to your account.',
        duplicate_ip_blocked: 'Referral blocked due to duplicate signup pattern.',
      };
      return res.status(400).json({ error: msgMap[result.reason] || 'Could not apply referral code.' });
    }
    const rewardRes = tryQualifyAndRewardReferral(db, req.user.id);
    return res.json({ applied: true, ...rewardRes });
  });

  return router;
}
