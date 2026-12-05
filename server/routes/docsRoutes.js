import express from 'express';

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'PakRecommend B2B Recommendation API',
    version: '1.0.0',
    description:
      'Multi-tenant REST API for Pakistani Recipes, Fashion, and Travel recommendations. Supports tenant BYO catalogs with vector embeddings, multilingual responses (English, Urdu, Hinglish), and per-key rate/quota enforcement.',
  },
  servers: [{ url: '/api/v1', description: 'Production v1 API' }],
  components: {
    securitySchemes: {
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
      },
    },
  },
  security: [{ ApiKeyAuth: [] }],
  paths: {
    '/recommend': {
      post: {
        summary: 'Generate personalized recommendations',
        description:
          'Retrieves from your organization catalog first (tenant-isolated), or falls back to the public Pakistani dataset if enabled.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  category: { type: 'string', enum: ['recipes', 'fashion', 'travel'], default: 'recipes' },
                  preferences: { type: 'object', example: { diet: 'Halal', spiceLevel: 'Medium' } },
                  freeText: { type: 'string', example: 'quick spicy chicken dinner' },
                  language: { type: 'string', enum: ['en', 'ur', 'hinglish'], default: 'en' },
                },
              },
              example: {
                category: 'recipes',
                preferences: { diet: 'Halal', spiceLevel: 'Medium' },
                freeText: 'quick chicken karahi',
                language: 'en',
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Successful recommendation response',
            content: {
              'application/json': {
                example: {
                  requestId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
                  apiVersion: 'v1',
                  orgId: 1,
                  source: 'org_catalog',
                  language: 'en',
                  recommendations: [
                    {
                      title: 'Signature Chicken Karahi',
                      description: 'Wok-seared chicken with fresh tomatoes & ginger',
                      pricePkr: 1450,
                      tags: ['spicy', 'dinner'],
                      whyRecommended: 'Matched from your restaurant catalog.',
                    },
                  ],
                },
              },
            },
          },
          401: { description: 'Missing or invalid x-api-key header' },
          403: { description: 'Revoked key, suspended org, or disallowed Origin' },
          429: { description: 'Per-key rate limit or monthly plan quota exceeded (check Retry-After)' },
        },
      },
    },
  },
};

export function createDocsRouter() {
  const router = express.Router();

  router.get('/api/openapi.json', (_req, res) => {
    return res.json(OPENAPI_SPEC);
  });

  router.get('/docs', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PakRecommend API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f8fafc; }
    .topbar-custom { background: #064e3b; color: #fff; padding: 16px 24px; }
    .topbar-custom h1 { margin: 0 0 6px 0; font-size: 20px; }
    .curl-box { background: #0f172a; color: #e2e8f0; padding: 12px 16px; border-radius: 8px; font-family: monospace; font-size: 12px; overflow-x: auto; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="topbar-custom">
    <h1>PakRecommend B2B REST API (/api/v1)</h1>
    <div>Authenticate with header <code>x-api-key: pk_live_...</code></div>
    <div class="curl-box">curl -X POST http://localhost:3001/api/v1/recommend -H "Content-Type: application/json" -H "x-api-key: pk_live_YOUR_KEY" -d '{"category":"recipes","freeText":"spicy chicken","language":"en"}'</div>
  </div>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
    };
  </script>
</body>
</html>`);
  });

  return router;
}
