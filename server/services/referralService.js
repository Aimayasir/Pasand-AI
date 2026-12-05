import crypto from 'crypto';
import { grantPremiumDays } from '../models/subscriptionModel.js';

export const MAX_REFERRAL_REWARDS = 10;
export const REFERRAL_REWARD_DAYS = 7;

export function ensureReferralCode(db, userId) {
  const uid = Number(userId);
  const existing = db
    .prepare('SELECT code FROM referral_codes WHERE user_id = ?')
    .get(uid);
  if (existing?.code) return existing.code;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = `PA${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    try {
      db.prepare('INSERT INTO referral_codes (user_id, code) VALUES (?, ?)').run(uid, code);
      return code;
    } catch {
      // Retry on rare collision
    }
  }
  const fallback = `PA${uid}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  db.prepare('INSERT OR IGNORE INTO referral_codes (user_id, code) VALUES (?, ?)').run(uid, fallback);
  return fallback;
}

export function registerReferral(db, { referredUserId, code, signupIp = '' }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return { ok: false, reason: 'missing_code' };

  const owner = db
    .prepare('SELECT user_id, code FROM referral_codes WHERE upper(code) = ?')
    .get(cleanCode);
  if (!owner) return { ok: false, reason: 'invalid_code' };

  const referrerId = Number(owner.user_id);
  const refUserId = Number(referredUserId);
  if (referrerId === refUserId) {
    return { ok: false, reason: 'self_referral_blocked' };
  }

  // Block same-IP duplicate abuse within 24 hours
  const cleanIp = String(signupIp || '').trim();
  if (cleanIp && cleanIp !== '127.0.0.1' && cleanIp !== '::1') {
    const recentSameIp = db
      .prepare(
        "SELECT id FROM referrals WHERE referrer_id = ? AND signup_ip = ? AND created_at >= datetime('now', '-1 day')"
      )
      .get(referrerId, cleanIp);
    if (recentSameIp) {
      return { ok: false, reason: 'duplicate_ip_blocked' };
    }
  }

  const existing = db
    .prepare('SELECT id FROM referrals WHERE referred_user_id = ?')
    .get(refUserId);
  if (existing) {
    return { ok: false, reason: 'already_referred' };
  }

  db.prepare(
    'INSERT INTO referrals (referrer_id, referred_user_id, code, status, signup_ip) VALUES (?, ?, ?, ?, ?)'
  ).run(referrerId, refUserId, owner.code, 'pending', cleanIp);

  return { ok: true, referrerId, code: owner.code };
}

export function tryQualifyAndRewardReferral(db, referredUserId) {
  const refUserId = Number(referredUserId);
  const referral = db
    .prepare('SELECT * FROM referrals WHERE referred_user_id = ?')
    .get(refUserId);
  if (!referral || referral.status === 'rewarded') {
    return { rewarded: false, reason: referral ? 'already_rewarded' : 'no_referral' };
  }

  if (Number(referral.referrer_id) === refUserId) {
    return { rewarded: false, reason: 'self_referral_blocked' };
  }

  // Qualification check: completed onboarding AND at least 1 recommendation
  const userRow = db
    .prepare('SELECT onboarding_completed FROM users WHERE id = ?')
    .get(refUserId);
  if (!userRow || !userRow.onboarding_completed) {
    return { rewarded: false, reason: 'onboarding_incomplete' };
  }

  const histRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM history WHERE user_id = ?')
    .get(refUserId);
  if (!histRow || Number(histRow.cnt) < 1) {
    return { rewarded: false, reason: 'no_recommendation_yet' };
  }

  // Check referrer cap
  const rewardedRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM referrals WHERE referrer_id = ? AND status = 'rewarded'")
    .get(Number(referral.referrer_id));
  if (rewardedRow && Number(rewardedRow.cnt) >= MAX_REFERRAL_REWARDS) {
    db.prepare(
      "UPDATE referrals SET status = 'qualified', qualified_at = datetime('now') WHERE id = ? AND status = 'pending'"
    ).run(referral.id);
    return { rewarded: false, reason: 'referrer_cap_reached' };
  }

  // Idempotent atomic reward grant
  db.exec('BEGIN');
  try {
    const upd = db
      .prepare(
        "UPDATE referrals SET status = 'rewarded', reward_days = ?, qualified_at = COALESCE(qualified_at, datetime('now')), rewarded_at = datetime('now') WHERE id = ? AND status != 'rewarded'"
      )
      .run(REFERRAL_REWARD_DAYS, referral.id);

    if (upd.changes > 0) {
      grantPremiumDays(db, referral.referrer_id, REFERRAL_REWARD_DAYS, `referral:${referral.id}`);
      grantPremiumDays(db, refUserId, REFERRAL_REWARD_DAYS, `referral:${referral.id}`);
    }
    db.exec('COMMIT');
    return { rewarded: upd.changes > 0, days: REFERRAL_REWARD_DAYS };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getReferralStats(db, userId) {
  const uid = Number(userId);
  const code = ensureReferralCode(db, uid);
  const rows = db
    .prepare(
      'SELECT id, status, reward_days, created_at, rewarded_at FROM referrals WHERE referrer_id = ? ORDER BY created_at DESC'
    )
    .all(uid);

  const invitedCount = rows.length;
  const qualifiedCount = rows.filter((r) => r.status === 'qualified' || r.status === 'rewarded').length;
  const rewardedCount = rows.filter((r) => r.status === 'rewarded').length;
  const totalDaysEarned = rows.reduce((sum, r) => sum + (Number(r.reward_days) || 0), 0);

  return {
    code,
    invitedCount,
    qualifiedCount,
    rewardedCount,
    totalDaysEarned,
    maxRewards: MAX_REFERRAL_REWARDS,
    referrals: rows,
  };
}
