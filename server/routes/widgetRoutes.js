import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import { getMonthlyUsageCount, getOrgByWidgetKey, recordApiUsage } from '../models/orgModel.js';
import { isOriginAllowed } from '../middleware/apiKeyAuth.js';
import { retrieveTenantCatalog } from '../services/orgCatalogService.js';
import { listAllRecipesFromDb } from '../models/recipeModel.js';
import { generateText } from '../llm.js';

const widgetRecommendSchema = z.object({
  query: z.string().min(1).max(600),
  category: z.enum(['recipes', 'fashion', 'travel']).optional(),
  language: z.enum(['en', 'ur', 'hinglish']).optional(),
});

export function createWidgetRouter({ getDb, generateValidatedRecommendations, deps = {} }) {
  const router = express.Router();

  function validateWidgetOrigin(req, res, org) {
    const origin = req.headers.origin;
    if (origin) {
      if (!isOriginAllowed(origin, org.allowedDomains)) {
        res.status(403).json({
          error: { code: 'origin_not_allowed', message: `Origin ${origin} is not allowed for this widget.` },
        });
        return false;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    return true;
  }

  router.options('/api/widget/*', (req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-widget-key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    return res.status(204).end();
  });

  router.get('/api/widget/config', (req, res) => {
    const key = String(req.query?.key || req.headers['x-widget-key'] || '').trim();
    if (!key) {
      return res.status(400).json({ error: { code: 'missing_widget_key', message: 'Widget key is required.' } });
    }
    const org = getOrgByWidgetKey(getDb(), key);
    if (!org || org.status !== 'active') {
      return res.status(404).json({ error: { code: 'invalid_widget_key', message: 'Widget not found or inactive.' } });
    }
    if (!validateWidgetOrigin(req, res, org)) return;

    return res.json({
      orgName: org.name,
      widgetKey: org.widgetKey,
      config: {
        primaryColor: org.widgetConfig?.primaryColor || '#10b981',
        logoUrl: org.widgetConfig?.logoUrl || '',
        language: org.widgetConfig?.language || 'en',
        category: org.widgetConfig?.category || org.industry || 'recipes',
        title: org.widgetConfig?.title || `${org.name} Assistant`,
      },
    });
  });

  router.post('/api/widget/recommend', async (req, res) => {
    const startedAt = Date.now();
    const requestId = crypto.randomUUID();
    const key = String(req.headers['x-widget-key'] || req.query?.key || req.body?.widgetKey || '').trim();
    if (!key) {
      return res.status(401).json({ error: { code: 'missing_widget_key', message: 'Missing x-widget-key.' } });
    }

    const db = getDb();
    const org = getOrgByWidgetKey(db, key);
    if (!org || org.status !== 'active') {
      return res.status(403).json({ error: { code: 'invalid_widget_key', message: 'Invalid or suspended widget key.' } });
    }
    if (!validateWidgetOrigin(req, res, org)) return;

    const monthlyUsed = getMonthlyUsageCount(db, org.id);
    if (monthlyUsed >= (org.plan?.monthlyQuota || 5000)) {
      res.setHeader('Retry-After', '3600');
      return res.status(429).json({
        error: { code: 'monthly_quota_exceeded', message: 'Organization monthly quota exceeded.' },
      });
    }

    const parsed = widgetRecommendSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'validation_error', message: 'Query is required.' } });
    }

    const category = parsed.data.category || org.widgetConfig?.category || org.industry || 'recipes';
    const language = parsed.data.language || org.widgetConfig?.language || 'en';
    const query = parsed.data.query;

    try {
      const catalogMatches = await retrieveTenantCatalog(db, {
        orgId: org.id,
        category,
        queryText: query,
        embedFn: deps.embedText,
        limit: 5,
      });

      let recommendations = [];
      let source = 'org_catalog';

      if (catalogMatches.length > 0) {
        try {
          const llmFn = deps.generateText || generateText;
          const raw = await llmFn({
            system: `Recommend ONLY from ${org.name}'s catalog in JSON {"recommendations":[{"title":"...","description":"...","whyRecommended":"..."}]}. Language: ${language}.`,
            user: `Query: ${query}\nItems:\n${catalogMatches.map((c) => `- ${c.title}: ${c.description}`).join('\n')}`,
            responseMimeType: 'application/json',
          });
          const parsedJson = JSON.parse(raw);
          recommendations = parsedJson?.recommendations || [];
        } catch {
          recommendations = catalogMatches.slice(0, 3).map((c) => ({
            title: c.title,
            description: c.description,
            whyRecommended: `Recommended from ${org.name}`,
          }));
        }
      } else if (org.fallbackToPublic) {
        source = 'public_dataset';
        const dbRecipes = category === 'recipes' ? listAllRecipesFromDb(db) : null;
        const pub = await generateValidatedRecommendations(
          { category, preferences: {}, freeText: query, feedback: { liked: [], disliked: [] }, requestId, dbRecipes },
          deps
        );
        recommendations = pub.recommendations || [];
      }

      recordApiUsage(db, {
        orgId: org.id,
        apiKeyId: null,
        endpoint: '/api/widget/recommend',
        method: 'POST',
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        requestId,
      });

      return res.json({ requestId, source, language, category, recommendations });
    } catch (err) {
      recordApiUsage(db, {
        orgId: org.id,
        apiKeyId: null,
        endpoint: '/api/widget/recommend',
        method: 'POST',
        statusCode: 500,
        latencyMs: Date.now() - startedAt,
        requestId,
      });
      return res.status(500).json({ error: { code: 'internal_error', message: err?.message || 'Widget error.' } });
    }
  });

  // Embeddable <script src="/widget.js" data-key="PUBLIC_WIDGET_KEY"></script>
  router.get('/widget.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(`(function(){
  var s = document.currentScript;
  if (!s) return;
  var key = s.getAttribute('data-key');
  if (!key) return;
  var baseUrl = new URL(s.src).origin;
  fetch(baseUrl + '/api/widget/config?key=' + encodeURIComponent(key))
    .then(function(r){ return r.json(); })
    .then(function(cfg){
      if (!cfg || !cfg.config) return;
      var c = cfg.config;
      var color = c.primaryColor || '#10b981';
      var isUrdu = c.language === 'ur';
      var host = document.createElement('div');
      host.id = 'pakrecommend-widget-root';
      document.body.appendChild(host);
      var shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<style>' +
        '.pr-btn{position:fixed;bottom:20px;right:20px;z-index:99999;width:56px;height:56px;border-radius:999px;border:none;color:#fff;cursor:pointer;box-shadow:0 10px 25px rgba(0,0,0,.2);font-size:22px;background:' + color + '}' +
        '.pr-box{position:fixed;bottom:88px;right:20px;z-index:99999;width:340px;max-width:calc(100vw - 32px);height:440px;background:#fff;color:#0f172a;border-radius:18px;box-shadow:0 18px 45px rgba(0,0,0,.2);display:none;flex-direction:column;overflow:hidden;font-family:system-ui,sans-serif;border:1px solid #e2e8f0}' +
        '.pr-hdr{padding:12px 14px;color:#fff;display:flex;align-items:center;justify-content:space-between;background:' + color + '}' +
        '.pr-msgs{flex:1;overflow-y:auto;padding:12px;background:#f8fafc;font-size:13px}' +
        '.pr-form{display:flex;gap:6px;padding:10px;border-top:1px solid #e2e8f0;background:#fff}' +
        '.pr-in{flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px}' +
        '.pr-send{padding:8px 12px;border:none;border-radius:10px;color:#fff;cursor:pointer;font-weight:600;background:' + color + '}' +
        '.pr-card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px;margin-bottom:8px}' +
      '</style>' +
      '<button class="pr-btn" aria-label="Open Assistant">✨</button>' +
      '<div class="pr-box" dir="' + (isUrdu ? 'rtl' : 'ltr') + '">' +
        '<div class="pr-hdr"><div style="display:flex;align-items:center;gap:8px">' +
          (c.logoUrl ? '<img src="' + c.logoUrl + '" style="width:24px;height:24px;border-radius:6px;object-fit:cover"/>' : '') +
          '<strong>' + (c.title || 'AI Assistant') + '</strong></div><button id="pr-close" style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px">✕</button></div>' +
        '<div class="pr-msgs" id="pr-msgs"><div class="pr-card">Ask for ' + c.category + ' recommendations!</div></div>' +
        '<form class="pr-form" id="pr-form"><input class="pr-in" id="pr-in" placeholder="Type here..."/><button class="pr-send" type="submit">Go</button></form>' +
      '</div>';
      var btn = shadow.querySelector('.pr-btn');
      var box = shadow.querySelector('.pr-box');
      var msgs = shadow.getElementById('pr-msgs');
      btn.onclick = function(){ box.style.display = box.style.display === 'flex' ? 'none' : 'flex'; };
      shadow.getElementById('pr-close').onclick = function(){ box.style.display = 'none'; };
      shadow.getElementById('pr-form').onsubmit = function(e){
        e.preventDefault();
        var inp = shadow.getElementById('pr-in');
        var q = inp.value.trim();
        if (!q) return;
        inp.value = '';
        msgs.innerHTML += '<div class="pr-card" style="background:#ecfdf5"><strong>You:</strong> ' + q.replace(/</g,'&lt;') + '</div>';
        fetch(baseUrl + '/api/widget/recommend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-widget-key': key },
          body: JSON.stringify({ query: q, category: c.category, language: c.language })
        }).then(function(r){ return r.json(); }).then(function(data){
          var recs = data.recommendations || [];
          if (!recs.length) { msgs.innerHTML += '<div class="pr-card">No matches found.</div>'; return; }
          recs.forEach(function(item){
            msgs.innerHTML += '<div class="pr-card"><strong>' + (item.title || '') + '</strong><div style="color:#475569;margin-top:4px">' + (item.whyRecommended || item.description || '') + '</div></div>';
          });
          msgs.scrollTop = msgs.scrollHeight;
        });
      };
    });
})();`);
  });

  return router;
}
