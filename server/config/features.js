export function isPremiumEnabled() {
  return String(process.env.PREMIUM_ENABLED || 'false').toLowerCase() === 'true';
}

export function getFairUseConfig() {
  const daily = Number(process.env.FAIR_USE_DAILY_AI_LIMIT);
  const perMin = Number(process.env.FAIR_USE_MAX_PER_MINUTE);
  return {
    dailyAiLimit: Number.isFinite(daily) && daily > 0 ? Math.round(daily) : 30,
    maxPerMinute: Number.isFinite(perMin) && perMin > 0 ? Math.round(perMin) : 5,
  };
}

export function getPublicAppConfig() {
  const premiumEnabled = isPremiumEnabled();
  return {
    premiumEnabled,
    betaFree: !premiumEnabled,
    fairUse: getFairUseConfig(),
  };
}
