import { getFairUseConfig, isPremiumEnabled } from '../config/features.js';

export function getDailyPeriodKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function getWeeklyPeriodKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function hydratePlan(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    pricePkr: row.price_pkr,
    interval: row.interval,
    dailyAiLimit: row.daily_ai_limit,
    weeklyPlanLimit: row.weekly_plan_limit,
    maxProfiles: row.max_profiles,
    canExportShoppingList: Boolean(row.can_export_shopping_list),
    features: JSON.parse(row.features_json || '[]'),
  };
}

export function listPlans(db) {
  return db
    .prepare('SELECT * FROM plans ORDER BY price_pkr ASC')
    .all()
    .map(hydratePlan);
}

export function getUserSubscription(db, userId) {
  const sub = db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
    .get(Number(userId));

  if (!sub || sub.status !== 'active') {
    const freePlan = hydratePlan(db.prepare("SELECT * FROM plans WHERE id = 'free'").get());
    return {
      plan: freePlan,
      subscription: sub
        ? {
            id: sub.id,
            planId: sub.plan_id,
            status: sub.status,
            provider: sub.provider,
            providerRef: sub.provider_ref,
            currentPeriodStart: sub.current_period_start,
            currentPeriodEnd: sub.current_period_end,
          }
        : {
            planId: 'free',
            status: 'active',
            provider: 'free',
            providerRef: '',
          },
    };
  }

  const plan =
    hydratePlan(db.prepare('SELECT * FROM plans WHERE id = ?').get(sub.plan_id)) ||
    hydratePlan(db.prepare("SELECT * FROM plans WHERE id = 'free'").get());

  return {
    plan,
    subscription: {
      id: sub.id,
      planId: sub.plan_id,
      status: sub.status,
      provider: sub.provider,
      providerRef: sub.provider_ref,
      currentPeriodStart: sub.current_period_start,
      currentPeriodEnd: sub.current_period_end,
    },
  };
}

export function getUsageCount(db, userId, metric, periodKey) {
  const row = db
    .prepare('SELECT count FROM usage_counters WHERE user_id = ? AND metric = ? AND period_key = ?')
    .get(Number(userId), String(metric), String(periodKey));
  return row ? Number(row.count) : 0;
}

export function incrementUsageCounter(db, userId, metric, periodKey) {
  db.prepare(`
    INSERT INTO usage_counters (user_id, metric, period_key, count)
    VALUES (?, ?, ?, 1)
    ON CONFLICT(user_id, metric, period_key)
    DO UPDATE SET count = count + 1, updated_at = datetime('now')
  `).run(Number(userId), String(metric), String(periodKey));

  return getUsageCount(db, userId, metric, periodKey);
}

export function getUserPlanAndUsage(db, userId) {
  const { plan, subscription } = getUserSubscription(db, userId);
  const dailyKey = getDailyPeriodKey();
  const weeklyKey = getWeeklyPeriodKey();

  const aiToday = getUsageCount(db, userId, 'ai_recommendations', dailyKey);
  const plansThisWeek = getUsageCount(db, userId, 'meal_plans', weeklyKey);
  const profilesRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM family_profiles WHERE user_id = ?')
    .get(Number(userId));

  if (!isPremiumEnabled()) {
    const fairUse = getFairUseConfig();
    return {
      plan: {
        ...plan,
        id: 'beta_free',
        name: 'Free Beta',
        pricePkr: 0,
        dailyAiLimit: fairUse.dailyAiLimit,
        weeklyPlanLimit: null,
        maxProfiles: 4,
        canExportShoppingList: true,
      },
      subscription,
      usage: {
        aiRecommendationsToday: aiToday,
        dailyAiLimit: fairUse.dailyAiLimit,
        mealPlansThisWeek: plansThisWeek,
        weeklyPlanLimit: null,
        familyProfilesCount: profilesRow ? Number(profilesRow.cnt) : 0,
        maxProfiles: 4,
      },
    };
  }

  return {
    plan,
    subscription,
    usage: {
      aiRecommendationsToday: aiToday,
      dailyAiLimit: plan?.dailyAiLimit ?? null,
      mealPlansThisWeek: plansThisWeek,
      weeklyPlanLimit: plan?.weeklyPlanLimit ?? null,
      familyProfilesCount: profilesRow ? Number(profilesRow.cnt) : 0,
      maxProfiles: plan?.maxProfiles ?? 1,
    },
  };
}

export function activateSubscription(db, userId, { planId = 'premium', provider = 'mock', providerRef = '' }) {
  const start = new Date();
  const end = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);

  db.prepare(`
    INSERT INTO subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_start, current_period_end)
    VALUES (?, ?, 'active', ?, ?, ?, ?)
    ON CONFLICT(user_id)
    DO UPDATE SET
      plan_id = excluded.plan_id,
      status = 'active',
      provider = excluded.provider,
      provider_ref = excluded.provider_ref,
      current_period_start = excluded.current_period_start,
      current_period_end = excluded.current_period_end,
      updated_at = datetime('now')
  `).run(
    Number(userId),
    String(planId),
    String(provider),
    String(providerRef),
    start.toISOString(),
    end.toISOString()
  );

  return getUserPlanAndUsage(db, userId);
}

export function grantPremiumDays(db, userId, days = 7, providerRef = 'referral') {
  const existing = db
    .prepare('SELECT plan_id, status, current_period_end FROM subscriptions WHERE user_id = ?')
    .get(Number(userId));
  const now = new Date();
  const baseTime =
    existing &&
    existing.plan_id === 'premium' &&
    existing.status === 'active' &&
    existing.current_period_end &&
    new Date(existing.current_period_end).getTime() > now.getTime()
      ? new Date(existing.current_period_end).getTime()
      : now.getTime();

  const nextEnd = new Date(baseTime + Number(days) * 24 * 60 * 60 * 1000);
  db.prepare(`
    INSERT INTO subscriptions (user_id, plan_id, status, provider, provider_ref, current_period_start, current_period_end)
    VALUES (?, 'premium', 'active', 'referral', ?, ?, ?)
    ON CONFLICT(user_id)
    DO UPDATE SET
      plan_id = 'premium',
      status = 'active',
      provider = 'referral',
      provider_ref = excluded.provider_ref,
      current_period_end = excluded.current_period_end,
      updated_at = datetime('now')
  `).run(Number(userId), String(providerRef), now.toISOString(), nextEnd.toISOString());

  return getUserPlanAndUsage(db, userId);
}

export function cancelSubscription(db, userId) {
  db.prepare(`
    UPDATE subscriptions
    SET status = 'cancelled', updated_at = datetime('now')
    WHERE user_id = ?
  `).run(Number(userId));

  return getUserPlanAndUsage(db, userId);
}

export function listFamilyProfiles(db, userId) {
  return db
    .prepare('SELECT * FROM family_profiles WHERE user_id = ? ORDER BY id ASC')
    .all(Number(userId))
    .map((r) => ({
      id: r.id,
      name: r.name,
      diet: r.diet,
      allergies: JSON.parse(r.allergies_json || '[]'),
      spiceLevel: r.spice_level,
      createdAt: r.created_at,
    }));
}

export function addFamilyProfile(db, userId, { name, diet = 'Any Diet', allergies = [], spiceLevel = 'Medium' }) {
  const info = db
    .prepare(`
      INSERT INTO family_profiles (user_id, name, diet, allergies_json, spice_level)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(
      Number(userId),
      String(name).trim(),
      String(diet || 'Any Diet'),
      JSON.stringify(Array.isArray(allergies) ? allergies : []),
      String(spiceLevel || 'Medium')
    );

  const row = db.prepare('SELECT * FROM family_profiles WHERE id = ?').get(Number(info.lastInsertRowid));
  return {
    id: row.id,
    name: row.name,
    diet: row.diet,
    allergies: JSON.parse(row.allergies_json || '[]'),
    spiceLevel: row.spice_level,
    createdAt: row.created_at,
  };
}

export function deleteFamilyProfile(db, userId, profileId) {
  const res = db
    .prepare('DELETE FROM family_profiles WHERE id = ? AND user_id = ?')
    .run(Number(profileId), Number(userId));
  return res.changes > 0;
}
