import { getMonthlyUsageCount, recordApiUsage, verifyApiKey } from '../models/orgModel.js';

export function isOriginAllowed(origin, allowedDomains = []) {
  if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) {
    return true;
  }
  if (!origin) return true;
  let originHost = '';
  try {
    originHost = new URL(origin).hostname.toLowerCase();
  } catch {
    originHost = String(origin).toLowerCase();
  }

  return allowedDomains.some((raw) => {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return false;
    if (clean === '*') return true;
    try {
      const parsed = clean.includes('://') ? new URL(clean).hostname.toLowerCase() : clean.replace(/\/.*$/, '');
      return originHost === parsed || originHost.endsWith(`.${parsed}`);
    } catch {
      return originHost === clean;
    }
  });
}

export function createApiKeyAuthMiddleware(getDb) {
  const keyBuckets = new Map();

  return (req, res, next) => {
    const rawKey = req.headers['x-api-key'];
    if (!rawKey || typeof rawKey !== 'string') {
      return res.status(401).json({
        error: { code: 'missing_api_key', message: 'Missing x-api-key header.' },
      });
    }

    const db = getDb();
    const verified = verifyApiKey(db, rawKey);
    if (!verified) {
      return res.status(401).json({
        error: { code: 'invalid_api_key', message: 'Invalid API key.' },
      });
    }

    const { apiKey, org } = verified;
    if (apiKey.status !== 'active') {
      return res.status(403).json({
        error: { code: 'revoked_api_key', message: 'This API key has been revoked.' },
      });
    }

    if (org.status !== 'active') {
      return res.status(403).json({
        error: { code: 'org_suspended', message: 'Organization is currently suspended.' },
      });
    }

    // CORS restricted to organization's allowed domains
    const origin = req.headers.origin;
    if (origin) {
      if (!isOriginAllowed(origin, org.allowedDomains)) {
        return res.status(403).json({
          error: { code: 'origin_not_allowed', message: `Origin ${origin} is not in organization allow-list.` },
        });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }

    // Per-key rate limiting (requests per minute)
    const now = Date.now();
    const limitPerMin = org.plan?.rateLimitPerMin || 30;
    const bucketKey = `key:${apiKey.id}`;
    const timestamps = (keyBuckets.get(bucketKey) || []).filter((t) => now - t < 60_000);
    if (timestamps.length >= limitPerMin) {
      recordApiUsage(db, {
        orgId: org.id,
        apiKeyId: apiKey.id,
        endpoint: req.originalUrl || req.path,
        method: req.method,
        statusCode: 429,
        latencyMs: 0,
      });
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        error: {
          code: 'rate_limit_exceeded',
          message: `Per-key rate limit exceeded (${limitPerMin} req/min). Retry after 60 seconds.`,
        },
      });
    }
    timestamps.push(now);
    keyBuckets.set(bucketKey, timestamps);

    // Monthly quota check
    const monthlyUsed = getMonthlyUsageCount(db, org.id);
    const monthlyQuota = org.plan?.monthlyQuota || 5000;
    if (monthlyUsed >= monthlyQuota) {
      recordApiUsage(db, {
        orgId: org.id,
        apiKeyId: apiKey.id,
        endpoint: req.originalUrl || req.path,
        method: req.method,
        statusCode: 429,
        latencyMs: 0,
      });
      res.setHeader('Retry-After', '3600');
      return res.status(429).json({
        error: {
          code: 'monthly_quota_exceeded',
          message: `Monthly quota exceeded (${monthlyUsed}/${monthlyQuota} on ${org.plan?.name} plan).`,
        },
      });
    }

    req.org = org;
    req.apiKey = apiKey;
    return next();
  };
}
