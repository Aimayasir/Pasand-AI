import { getUserPlanAndUsage } from '../models/subscriptionModel.js';
import { getFairUseConfig, isPremiumEnabled } from '../config/features.js';

const perDbMinuteHits = new WeakMap();

function getDbHitsMap(db) {
  let map = perDbMinuteHits.get(db);
  if (!map) {
    map = new Map();
    perDbMinuteHits.set(db, map);
  }
  return map;
}

function isFairUseMinuteLimitExceeded(db, userId, maxPerMinute) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const map = getDbHitsMap(db);
  const existing = (map.get(userId) || []).filter((ts) => ts > windowStart);
  map.set(userId, existing);
  return existing.length >= maxPerMinute;
}

export function recordFairUseMinuteHit(db, userId) {
  if (!db || !userId) return;
  const now = Date.now();
  const windowStart = now - 60_000;
  const map = getDbHitsMap(db);
  const existing = (map.get(userId) || []).filter((ts) => ts > windowStart);
  existing.push(now);
  map.set(userId, existing);
}

export function resetFairUseRateLimitsForTests(db) {
  if (db) {
    perDbMinuteHits.delete(db);
  }
}

export function requireAiQuota(getDb) {
  return (req, res, next) => {
    if (!req.user?.id) return next();
    const db = getDb();
    const { plan, usage } = getUserPlanAndUsage(db, req.user.id);

    if (!isPremiumEnabled()) {
      const fairUse = getFairUseConfig();
      if (isFairUseMinuteLimitExceeded(db, req.user.id, fairUse.maxPerMinute)) {
        res.setHeader('Retry-After', '60');
        return res.status(429).json({
          error: 'Too many AI requests in a short time. Please wait a minute and try again.',
          code: 'fair_use_rate_limited',
          retryAfterSeconds: 60,
          upgradeRequired: false,
        });
      }
      if (usage.aiRecommendationsToday >= fairUse.dailyAiLimit) {
        return res.status(429).json({
          error: 'Daily fair-use limit reached, try again tomorrow.',
          code: 'fair_use_exceeded',
          metric: 'ai_recommendations',
          limit: fairUse.dailyAiLimit,
          used: usage.aiRecommendationsToday,
          upgradeRequired: false,
        });
      }
      req.planUsage = { plan, usage };
      return next();
    }

    if (
      plan?.dailyAiLimit !== null &&
      plan?.dailyAiLimit !== undefined &&
      usage.aiRecommendationsToday >= plan.dailyAiLimit
    ) {
      return res.status(402).json({
        error: `Daily AI recommendation limit reached (${usage.aiRecommendationsToday}/${plan.dailyAiLimit} on ${plan.name} plan). Upgrade to Premium for unlimited recommendations.`,
        code: 'quota_exceeded',
        metric: 'ai_recommendations',
        limit: plan.dailyAiLimit,
        used: usage.aiRecommendationsToday,
        upgradeRequired: true,
      });
    }
    req.planUsage = { plan, usage };
    return next();
  };
}

export function requireMealPlanQuota(getDb) {
  return (req, res, next) => {
    if (!req.user?.id) return next();
    if (!isPremiumEnabled()) return next();
    const db = getDb();
    const { plan, usage } = getUserPlanAndUsage(db, req.user.id);
    if (
      plan?.weeklyPlanLimit !== null &&
      plan?.weeklyPlanLimit !== undefined &&
      usage.mealPlansThisWeek >= plan.weeklyPlanLimit
    ) {
      return res.status(402).json({
        error: `Weekly meal plan limit reached (${usage.mealPlansThisWeek}/${plan.weeklyPlanLimit} on ${plan.name} plan). Upgrade to Premium for unlimited meal plans.`,
        code: 'quota_exceeded',
        metric: 'meal_plans',
        limit: plan.weeklyPlanLimit,
        used: usage.mealPlansThisWeek,
        upgradeRequired: true,
      });
    }
    req.planUsage = { plan, usage };
    return next();
  };
}

export function requireShoppingExportAccess(getDb) {
  return (req, res, next) => {
    if (!req.user?.id) return next();
    if (!isPremiumEnabled()) return next();
    const db = getDb();
    const { plan } = getUserPlanAndUsage(db, req.user.id);
    if (!plan?.canExportShoppingList) {
      return res.status(403).json({
        error: 'Shopping list export & WhatsApp sharing is a Premium feature. Upgrade to unlock.',
        code: 'premium_required',
        upgradeRequired: true,
      });
    }
    return next();
  };
}

export function requireFamilyProfileQuota(getDb) {
  return (req, res, next) => {
    if (!req.user?.id) return next();
    const db = getDb();
    const { plan, usage } = getUserPlanAndUsage(db, req.user.id);
    const maxProfiles = !isPremiumEnabled() ? 4 : (plan?.maxProfiles ?? 1);
    if (usage.familyProfilesCount >= maxProfiles) {
      return res.status(403).json({
        error: !isPremiumEnabled()
          ? `Maximum of ${maxProfiles} family profiles reached.`
          : `Profile limit reached (${usage.familyProfilesCount}/${maxProfiles} on ${plan?.name || 'Free'} plan). Upgrade to Premium for up to 4 family profiles.`,
        code: 'quota_exceeded',
        metric: 'family_profiles',
        limit: maxProfiles,
        used: usage.familyProfilesCount,
        upgradeRequired: isPremiumEnabled(),
      });
    }
    return next();
  };
}
