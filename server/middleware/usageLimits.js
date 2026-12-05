import { getUserPlanAndUsage } from '../models/subscriptionModel.js';

export function requireAiQuota(getDb) {
  return (req, res, next) => {
    if (!req.user?.id) return next();
    const db = getDb();
    const { plan, usage } = getUserPlanAndUsage(db, req.user.id);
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
    if (usage.familyProfilesCount >= (plan?.maxProfiles ?? 1)) {
      return res.status(403).json({
        error: `Profile limit reached (${usage.familyProfilesCount}/${plan?.maxProfiles ?? 1} on ${plan?.name || 'Free'} plan). Upgrade to Premium for up to 4 family profiles.`,
        code: 'quota_exceeded',
        metric: 'family_profiles',
        limit: plan?.maxProfiles ?? 1,
        used: usage.familyProfilesCount,
        upgradeRequired: true,
      });
    }
    return next();
  };
}
