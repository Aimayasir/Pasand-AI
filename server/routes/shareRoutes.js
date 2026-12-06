import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';

const createShareSchema = z.object({
  category: z.enum(['recipes', 'fashion', 'travel']),
  title: z.string().min(1).max(200),
  item: z.record(z.string(), z.unknown()),
});

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSharedItem(item = {}) {
  const clean = { ...item };
  delete clean.email;
  delete clean.allergies;
  delete clean.userId;
  delete clean.user_id;
  delete clean.password_hash;
  delete clean.token;
  return clean;
}

export function createShareToken() {
  return crypto.randomBytes(16).toString('hex');
}

export function getActiveSharedItem(db, token) {
  const row = db
    .prepare(
      'SELECT id, token, category, title, item_json, created_at FROM shared_items WHERE token = ? AND revoked_at IS NULL'
    )
    .get(String(token || '').trim());
  if (!row) return null;
  let item = {};
  try {
    item = sanitizeSharedItem(JSON.parse(row.item_json || '{}'));
  } catch {
    item = {};
  }
  return {
    token: row.token,
    category: row.category,
    title: row.title,
    item,
    createdAt: row.created_at,
  };
}

export function renderPublicShareHtml(shared, origin = '') {
  const title = escapeHtml(shared.title || 'Pasand AI Recommendation');
  const categoryLabel = escapeHtml(
    shared.category === 'recipes'
      ? 'Pakistani Recipe'
      : shared.category === 'fashion'
        ? 'Pakistani Fashion'
        : 'Pakistan Travel'
  );
  const descRaw =
    shared.item?.whyRecommended ||
    shared.item?.description ||
    'Personalized Pakistani recipes, fashion and travel recommendations on Pasand AI.';
  const desc = escapeHtml(String(descRaw).slice(0, 200));
  const rawImg =
    shared.item?.imageUrl && String(shared.item.imageUrl).startsWith('/images/')
      ? `${origin}${shared.item.imageUrl}`
      : '';
  const ogImg = escapeHtml(rawImg);

  const facts = [];
  if (shared.category === 'recipes') {
    if (shared.item?.timeMinutes) facts.push(`${shared.item.timeMinutes} min`);
    if (shared.item?.servings) facts.push(`${shared.item.servings} servings`);
    if (shared.item?.estimatedCostRs) facts.push(`Rs. ${shared.item.estimatedCostRs}`);
  } else if (shared.category === 'fashion') {
    if (shared.item?.gender) facts.push(String(shared.item.gender));
    if (shared.item?.estimatedCostRs) facts.push(`Rs. ${shared.item.estimatedCostRs}`);
    if (Array.isArray(shared.item?.colorPalette)) facts.push(shared.item.colorPalette.slice(0, 2).join(', '));
  } else {
    if (shared.item?.destination) facts.push(String(shared.item.destination));
    if (shared.item?.bestSeason) facts.push(String(shared.item.bestSeason));
    if (shared.item?.estimatedCostRs) facts.push(`Rs. ${shared.item.estimatedCostRs}`);
  }

  const factsHtml = facts
    .map((f) => `<span class="pill">${escapeHtml(f)}</span>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Pasand AI</title>
  <meta name="description" content="${desc}" />
  <meta property="og:title" content="${title} — Pasand AI" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:type" content="article" />
  ${ogImg ? `<meta property="og:image" content="${ogImg}" />` : ''}
  <meta name="twitter:card" content="${ogImg ? 'summary_large_image' : 'summary'}" />
  <meta name="twitter:title" content="${title} — Pasand AI" />
  <meta name="twitter:description" content="${desc}" />
  ${ogImg ? `<meta name="twitter:image" content="${ogImg}" />` : ''}
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#FFFBF5; color:#1F2937; padding:24px; }
    .card { max-width:680px; margin:24px auto; background:#FFFFFF; border:1px solid #EADFD0; border-radius:24px; overflow:hidden; box-shadow:0 12px 32px rgba(11,110,79,0.08); }
    .hero { width:100%; max-height:340px; object-fit:cover; display:block; }
    .body { padding:28px; }
    .brand { font-size:12px; font-weight:700; color:#0B6E4F; letter-spacing:0.06em; text-transform:uppercase; }
    h1 { margin:8px 0 12px; font-size:28px; line-height:1.2; color:#1F2937; }
    .pills { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
    .pill { background:#E3F3EC; color:#095A41; padding:5px 12px; border-radius:999px; font-size:12px; font-weight:600; }
    .desc { font-size:15px; line-height:1.6; color:#4B5563; }
    .cta { display:inline-block; margin-top:24px; background:#0B6E4F; color:#FFFFFF; text-decoration:none; padding:12px 22px; border-radius:14px; font-weight:700; font-size:14px; }
    .foot { margin-top:20px; font-size:12px; color:#6B7280; }
  </style>
</head>
<body>
  <article class="card">
    ${ogImg ? `<img class="hero" src="${ogImg}" alt="${title}" />` : ''}
    <div class="body">
      <div class="brand">Pasand AI · ${categoryLabel}</div>
      <h1>${title}</h1>
      <div class="pills">${factsHtml}</div>
      <p class="desc">${desc}</p>
      <a class="cta" href="/register">Create your own on Pasand AI</a>
      <p class="foot">Pasand AI — Aap ki pasand, AI ki samajh.</p>
    </div>
  </article>
</body>
</html>`;
}

export function createShareRouter({ getDb, requireAuth }) {
  const router = express.Router();

  router.post('/', requireAuth, (req, res) => {
    const parsed = createShareSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid share payload.' });
    }
    const db = getDb();
    const { category, title, item } = parsed.data;
    const sanitized = sanitizeSharedItem(item);
    const token = createShareToken();

    db.prepare(
      'INSERT INTO shared_items (token, user_id, category, title, item_json) VALUES (?, ?, ?, ?, ?)'
    ).run(token, Number(req.user.id), category, title.trim(), JSON.stringify(sanitized));

    return res.status(201).json({
      token,
      shareUrl: `/s/${token}`,
    });
  });

  router.delete('/:token', requireAuth, (req, res) => {
    const db = getDb();
    const token = String(req.params.token || '').trim();
    const info = db
      .prepare(
        "UPDATE shared_items SET revoked_at = datetime('now') WHERE token = ? AND user_id = ? AND revoked_at IS NULL"
      )
      .run(token, Number(req.user.id));

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Shared link not found or already revoked.' });
    }
    return res.json({ revoked: true, token });
  });

  return router;
}
