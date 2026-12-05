import crypto from 'crypto';

export const B2B_PLANS = {
  starter: {
    id: 'starter',
    name: 'Starter',
    pricePkr: 4999,
    monthlyQuota: 5000,
    rateLimitPerMin: 30,
    maxCatalogItems: 250,
    features: ['5,000 API calls / month', '30 req/min per key', 'Up to 250 catalog items', 'Embeddable widget'],
  },
  business: {
    id: 'business',
    name: 'Business',
    pricePkr: 19999,
    monthlyQuota: 50000,
    rateLimitPerMin: 120,
    maxCatalogItems: 2500,
    features: ['50,000 API calls / month', '120 req/min per key', 'Up to 2,500 catalog items', 'Custom domain allow-list & Urdu/Hinglish widget'],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    pricePkr: 59999,
    monthlyQuota: 500000,
    rateLimitPerMin: 600,
    maxCatalogItems: 25000,
    features: ['500,000 API calls / month', '600 req/min per key', 'Up to 25,000 catalog items', 'Dedicated SLA & custom team roles'],
  },
};

export function getMonthKey(date = new Date()) {
  return date.toISOString().slice(0, 7); // YYYY-MM
}

export function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function generateRawApiKey() {
  return `pk_live_${crypto.randomBytes(16).toString('hex')}`;
}

function generateWidgetKey() {
  return `wk_pub_${crypto.randomBytes(12).toString('hex')}`;
}

function slugify(name) {
  const base = String(name || 'org')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'org';
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

export function hydrateOrg(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    industry: row.industry,
    planId: row.plan_id,
    plan: B2B_PLANS[row.plan_id] || B2B_PLANS.starter,
    status: row.status,
    allowedDomains: JSON.parse(row.allowed_domains_json || '[]'),
    fallbackToPublic: Boolean(row.fallback_to_public),
    widgetKey: row.widget_key,
    widgetConfig: JSON.parse(row.widget_config_json || '{}'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function addAuditLog(db, { orgId = null, userId = null, action, targetType = '', targetId = '', details = {} }) {
  db.prepare(`
    INSERT INTO audit_logs (org_id, user_id, action, target_type, target_id, details_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    orgId ? Number(orgId) : null,
    userId ? Number(userId) : null,
    String(action),
    String(targetType),
    String(targetId),
    JSON.stringify(details || {})
  );
}

export function createOrganization(db, { userId, name, industry = 'recipes', planId = 'starter' }) {
  const slug = slugify(name);
  const widgetKey = generateWidgetKey();
  const widgetConfig = {
    primaryColor: '#10b981',
    logoUrl: '',
    language: 'en',
    category: industry,
    title: `${String(name).trim()} AI`,
  };

  db.exec('BEGIN');
  let orgId;
  try {
    const info = db
      .prepare(`
        INSERT INTO organizations (name, slug, industry, plan_id, widget_key, widget_config_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(name).trim(),
        slug,
        String(industry),
        B2B_PLANS[planId] ? planId : 'starter',
        widgetKey,
        JSON.stringify(widgetConfig)
      );
    orgId = Number(info.lastInsertRowid);

    db.prepare(`
      INSERT INTO org_members (org_id, user_id, role)
      VALUES (?, ?, 'owner')
    `).run(orgId, Number(userId));

    addAuditLog(db, {
      orgId,
      userId,
      action: 'org.created',
      targetType: 'organization',
      targetId: String(orgId),
      details: { name, industry, planId },
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return hydrateOrg(db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId));
}

export function getUserOrganizations(db, userId) {
  const rows = db
    .prepare(`
      SELECT o.*, m.role AS member_role
      FROM organizations o
      JOIN org_members m ON m.org_id = o.id
      WHERE m.user_id = ?
      ORDER BY o.id ASC
    `)
    .all(Number(userId));
  return rows.map((r) => ({ ...hydrateOrg(r), memberRole: r.member_role }));
}

export function getOrgByIdForUser(db, orgId, userId) {
  const row = db
    .prepare(`
      SELECT o.*, m.role AS member_role
      FROM organizations o
      JOIN org_members m ON m.org_id = o.id
      WHERE o.id = ? AND m.user_id = ?
    `)
    .get(Number(orgId), Number(userId));
  if (!row) return null;
  return { ...hydrateOrg(row), memberRole: row.member_role };
}

export function getOrgByWidgetKey(db, widgetKey) {
  const row = db
    .prepare('SELECT * FROM organizations WHERE widget_key = ?')
    .get(String(widgetKey || '').trim());
  return hydrateOrg(row);
}

export function updateOrgSettings(db, orgId, userId, updates = {}) {
  const existing = db.prepare('SELECT * FROM organizations WHERE id = ?').get(Number(orgId));
  if (!existing) return null;

  const cur = hydrateOrg(existing);
  const nextName = typeof updates.name === 'string' && updates.name.trim() ? updates.name.trim() : cur.name;
  const nextIndustry = updates.industry || cur.industry;
  const nextPlan = updates.planId && B2B_PLANS[updates.planId] ? updates.planId : cur.planId;
  const nextDomains = Array.isArray(updates.allowedDomains) ? updates.allowedDomains : cur.allowedDomains;
  const nextFallback =
    updates.fallbackToPublic !== undefined ? (updates.fallbackToPublic ? 1 : 0) : cur.fallbackToPublic ? 1 : 0;
  const nextWidgetConfig = updates.widgetConfig
    ? { ...cur.widgetConfig, ...updates.widgetConfig }
    : cur.widgetConfig;

  db.prepare(`
    UPDATE organizations
    SET name = ?, industry = ?, plan_id = ?, allowed_domains_json = ?,
        fallback_to_public = ?, widget_config_json = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    nextName,
    nextIndustry,
    nextPlan,
    JSON.stringify(nextDomains),
    nextFallback,
    JSON.stringify(nextWidgetConfig),
    Number(orgId)
  );

  addAuditLog(db, {
    orgId,
    userId,
    action: 'org.updated',
    targetType: 'organization',
    targetId: String(orgId),
    details: { planId: nextPlan, industry: nextIndustry },
  });

  return hydrateOrg(db.prepare('SELECT * FROM organizations WHERE id = ?').get(Number(orgId)));
}

export function createApiKey(db, { orgId, userId, name = 'Default Key' }) {
  const plainKey = generateRawApiKey();
  const keyPrefix = `${plainKey.slice(0, 12)}...`;
  const keyHash = hashApiKey(plainKey);

  const info = db
    .prepare(`
      INSERT INTO api_keys (org_id, name, key_prefix, key_hash, created_by)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(Number(orgId), String(name).trim(), keyPrefix, keyHash, userId ? Number(userId) : null);

  const keyId = Number(info.lastInsertRowid);
  addAuditLog(db, {
    orgId,
    userId,
    action: 'api_key.created',
    targetType: 'api_key',
    targetId: String(keyId),
    details: { name, keyPrefix },
  });

  const record = db
    .prepare('SELECT id, org_id, name, key_prefix, status, last_used_at, revoked_at, created_at FROM api_keys WHERE id = ?')
    .get(keyId);

  return {
    keyRecord: {
      id: record.id,
      orgId: record.org_id,
      name: record.name,
      keyPrefix: record.key_prefix,
      status: record.status,
      lastUsedAt: record.last_used_at,
      revokedAt: record.revoked_at,
      createdAt: record.created_at,
    },
    plainKey,
  };
}

export function listApiKeys(db, orgId) {
  return db
    .prepare('SELECT id, org_id, name, key_prefix, status, last_used_at, revoked_at, created_at FROM api_keys WHERE org_id = ? ORDER BY id DESC')
    .all(Number(orgId))
    .map((r) => ({
      id: r.id,
      orgId: r.org_id,
      name: r.name,
      keyPrefix: r.key_prefix,
      status: r.status,
      lastUsedAt: r.last_used_at,
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
    }));
}

export function revokeApiKey(db, orgId, keyId, userId) {
  const res = db
    .prepare("UPDATE api_keys SET status = 'revoked', revoked_at = datetime('now') WHERE id = ? AND org_id = ?")
    .run(Number(keyId), Number(orgId));
  if (res.changes > 0) {
    addAuditLog(db, {
      orgId,
      userId,
      action: 'api_key.revoked',
      targetType: 'api_key',
      targetId: String(keyId),
    });
  }
  return res.changes > 0;
}

export function rotateApiKey(db, orgId, keyId, userId) {
  const existing = db
    .prepare('SELECT id, name FROM api_keys WHERE id = ? AND org_id = ?')
    .get(Number(keyId), Number(orgId));
  if (!existing) return null;

  revokeApiKey(db, orgId, keyId, userId);
  const created = createApiKey(db, { orgId, userId, name: existing.name });
  addAuditLog(db, {
    orgId,
    userId,
    action: 'api_key.rotated',
    targetType: 'api_key',
    targetId: String(created.keyRecord.id),
    details: { previousKeyId: keyId },
  });
  return created;
}

export function verifyApiKey(db, rawKey) {
  if (!rawKey || typeof rawKey !== 'string') return null;
  const keyHash = hashApiKey(rawKey.trim());
  const row = db
    .prepare(`
      SELECT k.id AS key_id, k.org_id, k.name AS key_name, k.key_prefix, k.status AS key_status,
             o.*
      FROM api_keys k
      JOIN organizations o ON o.id = k.org_id
      WHERE k.key_hash = ?
    `)
    .get(keyHash);
  if (!row) return null;

  db.prepare("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(row.key_id);
  return {
    apiKey: {
      id: row.key_id,
      name: row.key_name,
      keyPrefix: row.key_prefix,
      status: row.key_status,
    },
    org: hydrateOrg(row),
  };
}

export function recordApiUsage(
  db,
  {
    orgId,
    apiKeyId = null,
    endpoint,
    method = 'POST',
    statusCode = 200,
    latencyMs = 0,
    tokensUsed = 0,
    costUsd = 0,
    requestId = '',
  }
) {
  const periodMonth = getMonthKey();
  db.prepare(`
    INSERT INTO api_usage (
      org_id, api_key_id, endpoint, method, status_code, latency_ms, tokens_used, cost_usd, request_id, period_month
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(orgId),
    apiKeyId ? Number(apiKeyId) : null,
    String(endpoint),
    String(method),
    Number(statusCode),
    Number(latencyMs) || 0,
    Number(tokensUsed) || 0,
    Number(costUsd) || 0,
    String(requestId || ''),
    periodMonth
  );
}

export function getMonthlyUsageCount(db, orgId, periodMonth = getMonthKey()) {
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM api_usage WHERE org_id = ? AND period_month = ?')
    .get(Number(orgId), String(periodMonth));
  return row ? Number(row.cnt) : 0;
}

export function getOrgUsageStats(db, orgId, { status = '', date = '' } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const monthKey = getMonthKey();

  const todayRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM api_usage WHERE org_id = ? AND substr(created_at, 1, 10) = ?")
    .get(Number(orgId), today);
  const monthRow = db
    .prepare('SELECT COUNT(*) AS cnt, AVG(latency_ms) AS avg_lat FROM api_usage WHERE org_id = ? AND period_month = ?')
    .get(Number(orgId), monthKey);
  const errRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM api_usage WHERE org_id = ? AND period_month = ? AND status_code >= 400')
    .get(Number(orgId), monthKey);

  const monthTotal = monthRow ? Number(monthRow.cnt) : 0;
  const errCount = errRow ? Number(errRow.cnt) : 0;
  const errorRate = monthTotal > 0 ? Math.round((errCount / monthTotal) * 1000) / 10 : 0;
  const avgLatencyMs = monthRow && monthRow.avg_lat ? Math.round(Number(monthRow.avg_lat)) : 0;

  // Last 7 days breakdown
  const dailyRows = db
    .prepare(`
      SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS cnt
      FROM api_usage
      WHERE org_id = ? AND created_at >= date('now', '-6 days')
      GROUP BY day
      ORDER BY day ASC
    `)
    .all(Number(orgId));
  const byDayMap = new Map(dailyRows.map((r) => [r.day, Number(r.cnt)]));
  const dailySeries = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    dailySeries.push({ date: d, count: byDayMap.get(d) || 0 });
  }

  // Filtered logs
  const clauses = ['u.org_id = ?'];
  const params = [Number(orgId)];
  if (status === 'error') {
    clauses.push('u.status_code >= 400');
  } else if (status === 'ok') {
    clauses.push('u.status_code < 400');
  } else if (status && /^\d{3}$/.test(status)) {
    clauses.push('u.status_code = ?');
    params.push(Number(status));
  }
  if (date) {
    clauses.push('substr(u.created_at, 1, 10) = ?');
    params.push(String(date).slice(0, 10));
  }

  const logs = db
    .prepare(`
      SELECT u.*, k.key_prefix
      FROM api_usage u
      LEFT JOIN api_keys k ON k.id = u.api_key_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY u.id DESC
      LIMIT 50
    `)
    .all(...params)
    .map((r) => ({
      id: r.id,
      endpoint: r.endpoint,
      method: r.method,
      statusCode: r.status_code,
      latencyMs: r.latency_ms,
      tokensUsed: r.tokens_used,
      costUsd: r.cost_usd,
      requestId: r.request_id,
      keyPrefix: r.key_prefix || 'widget',
      createdAt: r.created_at,
    }));

  return {
    requestsToday: todayRow ? Number(todayRow.cnt) : 0,
    requestsThisMonth: monthTotal,
    errorRate,
    avgLatencyMs,
    dailySeries,
    logs,
  };
}

export function listOrgMembers(db, orgId) {
  return db
    .prepare(`
      SELECT m.id, m.role, m.created_at, u.id AS user_id, u.name, u.email
      FROM org_members m
      JOIN users u ON u.id = m.user_id
      WHERE m.org_id = ?
      ORDER BY m.id ASC
    `)
    .all(Number(orgId))
    .map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      email: r.email,
      role: r.role,
      createdAt: r.created_at,
    }));
}

export function addOrgMemberByEmail(db, orgId, { email, role = 'viewer', addedByUserId }) {
  const user = db
    .prepare('SELECT id, name, email FROM users WHERE lower(email) = lower(?)')
    .get(String(email || '').trim());
  if (!user) return { error: 'No registered user found with that email.' };

  db.prepare(`
    INSERT INTO org_members (org_id, user_id, role)
    VALUES (?, ?, ?)
    ON CONFLICT(org_id, user_id) DO UPDATE SET role = excluded.role
  `).run(Number(orgId), Number(user.id), String(role));

  addAuditLog(db, {
    orgId,
    userId: addedByUserId,
    action: 'org_member.added',
    targetType: 'user',
    targetId: String(user.id),
    details: { email: user.email, role },
  });

  return { members: listOrgMembers(db, orgId) };
}

export function removeOrgMember(db, orgId, memberId, actorUserId) {
  const row = db
    .prepare('SELECT id, role FROM org_members WHERE id = ? AND org_id = ?')
    .get(Number(memberId), Number(orgId));
  if (!row) return { error: 'Member not found.' };
  if (row.role === 'owner') return { error: 'Cannot remove the organization owner.' };

  db.prepare('DELETE FROM org_members WHERE id = ? AND org_id = ?').run(Number(memberId), Number(orgId));
  addAuditLog(db, {
    orgId,
    userId: actorUserId,
    action: 'org_member.removed',
    targetType: 'org_member',
    targetId: String(memberId),
  });
  return { members: listOrgMembers(db, orgId) };
}

export function listCatalogItems(db, orgId, { category = '', includeEmbeddings = false } = {}) {
  const clauses = ['org_id = ?'];
  const params = [Number(orgId)];
  if (category) {
    clauses.push('category = ?');
    params.push(String(category));
  }
  const rows = db
    .prepare(`SELECT * FROM org_catalog_items WHERE ${clauses.join(' AND ')} ORDER BY id DESC`)
    .all(...params);
  return rows.map((r) => ({
    id: r.id,
    orgId: r.org_id,
    externalId: r.external_id,
    category: r.category,
    title: r.title,
    description: r.description,
    pricePkr: r.price_pkr,
    tags: JSON.parse(r.tags_json || '[]'),
    metadata: JSON.parse(r.metadata_json || '{}'),
    ...(includeEmbeddings ? { embedding: JSON.parse(r.embedding_json || '[]') } : {}),
    createdAt: r.created_at,
  }));
}

export function insertCatalogItems(db, orgId, userId, items = []) {
  const stmt = db.prepare(`
    INSERT INTO org_catalog_items (
      org_id, external_id, category, title, description, price_pkr, tags_json, metadata_json, embedding_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const it of items) {
      stmt.run(
        Number(orgId),
        String(it.externalId || ''),
        String(it.category || 'recipes'),
        String(it.title).trim(),
        String(it.description || ''),
        it.pricePkr !== null && it.pricePkr !== undefined && it.pricePkr !== '' ? Number(it.pricePkr) : null,
        JSON.stringify(Array.isArray(it.tags) ? it.tags : []),
        JSON.stringify(it.metadata || {}),
        JSON.stringify(Array.isArray(it.embedding) ? it.embedding : [])
      );
    }
    addAuditLog(db, {
      orgId,
      userId,
      action: 'catalog.imported',
      targetType: 'org_catalog',
      targetId: String(orgId),
      details: { count: items.length },
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return listCatalogItems(db, orgId);
}

export function deleteCatalogItem(db, orgId, itemId) {
  const res = db
    .prepare('DELETE FROM org_catalog_items WHERE id = ? AND org_id = ?')
    .run(Number(itemId), Number(orgId));
  return res.changes > 0;
}

export function listAuditLogs(db, orgId, limit = 30) {
  return db
    .prepare('SELECT * FROM audit_logs WHERE org_id = ? ORDER BY id DESC LIMIT ?')
    .all(Number(orgId), Number(limit))
    .map((r) => ({
      id: r.id,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      details: JSON.parse(r.details_json || '{}'),
      createdAt: r.created_at,
    }));
}

// Super-admin helpers
export function listAllOrgsWithUsage(db) {
  const monthKey = getMonthKey();
  const orgs = db.prepare('SELECT * FROM organizations ORDER BY id DESC').all().map(hydrateOrg);
  return orgs.map((org) => {
    const usageRow = db
      .prepare('SELECT COUNT(*) AS cnt, SUM(cost_usd) AS cost FROM api_usage WHERE org_id = ? AND period_month = ?')
      .get(org.id, monthKey);
    const keys = listApiKeys(db, org.id);
    return {
      ...org,
      requestsThisMonth: usageRow ? Number(usageRow.cnt) : 0,
      estimatedCostUsd: usageRow && usageRow.cost ? Number(usageRow.cost) : 0,
      keys,
    };
  });
}

export function setOrgStatusAdmin(db, orgId, status, adminUserId) {
  const res = db
    .prepare("UPDATE organizations SET status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(String(status), Number(orgId));
  if (res.changes > 0) {
    addAuditLog(db, {
      orgId,
      userId: adminUserId,
      action: `admin.org_${status}`,
      targetType: 'organization',
      targetId: String(orgId),
    });
  }
  return res.changes > 0;
}

export function setApiKeyStatusAdmin(db, keyId, status, adminUserId) {
  const res = db
    .prepare("UPDATE api_keys SET status = ?, revoked_at = CASE WHEN ? = 'revoked' THEN datetime('now') ELSE NULL END WHERE id = ?")
    .run(String(status), String(status), Number(keyId));
  if (res.changes > 0) {
    addAuditLog(db, {
      userId: adminUserId,
      action: `admin.api_key_${status}`,
      targetType: 'api_key',
      targetId: String(keyId),
    });
  }
  return res.changes > 0;
}

export function buildUsageCsvReport(db) {
  const rows = listAllOrgsWithUsage(db);
  const header = 'org_id,org_name,industry,plan_id,price_pkr,status,requests_this_month,monthly_quota\n';
  const lines = rows.map(
    (r) =>
      `${r.id},"${String(r.name).replace(/"/g, '""')}",${r.industry},${r.planId},${r.plan.pricePkr},${r.status},${r.requestsThisMonth},${r.plan.monthlyQuota}`
  );
  return header + lines.join('\n');
}
