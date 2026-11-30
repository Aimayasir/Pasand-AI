# RAG Hardening Progress Log

Project: AI Personalized Recommendation Generator (`ishmal-project`)
Branch: `rag-hardening`

---

## Phase 0 — Baseline

### Actions & Observations
- Extracted project archive to `C:\Users\aimay\.gemini\antigravity\scratch\ishmal-project`.
- Read all baseline files:
  - `README.md`, `server/index.js`, `server/llm.js`, `server/prompt.js`, `server/schemas.js`
  - `server/rag/{cost,diet,embeddings,recipes,vector}.js`, `server/scripts/build-index.js`
  - `src/services/aiService.js`, `src/pages/HomePage.jsx`, `src/components/RecommendationCard.jsx`, `src/utils/constants.js`, `test_suite.mjs`
- Verified `server/.env` and `data/recipes.index.json` are gitignored via `.gitignore` (`.env` and `data/recipes.index.json` rules) and excluded from `git ls-files`.
- Ran `npm install` in root (45 packages changed, audited 52 packages, 0 vulnerabilities) and verified `server/` dependencies (`npm install --prefix server --offline`: 72 packages, 0 vulnerabilities).
- Dataset snapshot: `data/pakistani_recipes.json` has 51 recipes; `data/ingredient_prices.json` has 125 ingredients (all `priceRs: null`).

### Baseline Test & Lint Results
- `npm test` (`node test_suite.mjs`): **PASSED** (all 6 test groups passed).
- `npm run lint` (`oxlint`): **PASSED** (0 errors, 1 pre-existing warning in `src/pages/SavedPage.jsx:96` `react(set-state-in-effect)`).

### Known Baseline Issues Identified for Upcoming Phases
1. `server/index.js` `generateValidatedRecommendations()` only catches `index_missing` for fallback; `index_model_mismatch` and embedding API errors (429/503, empty vector, etc.) are re-thrown and surface as 502s.
2. `parseMinutes()` in `server/rag/recipes.js` only reads the first number (`"3 hours"` -> `3`, `"1 hour 15 minutes"` -> `1`).
3. `server/rag/cost.js` does not parse quantities/units and sums raw `priceRs` once per ingredient.
4. `server/rag/recipes.js` lacks allergy hard filters, cuisine routing, Roman Urdu synonyms, hybrid scoring, fallback ladder, query embedding cache, and post-generation diet/allergy checks.

---

## Phase 1 — Fix the 502 Error & Harden Fallback

### Changes
- **`server/llm.js` & `server/rag/embeddings.js`**: Exported `scrubKey()` and enhanced it to redact both `GEMINI_API_KEY` and any `AIza...` key pattern; tagged empty-vector and embedding errors with `code = 'embed_failed'`.
- **`server/rag/recipes.js`**: Added dependency injection support (`deps.loadRecipeIndex`, `deps.embedText`) in `retrieveRecipes` and explicit empty-vector guard throwing `embed_failed` instead of silently scoring `0`.
- **`server/index.js`**:
  - Wrapped the entire `retrieveRecipes()` call in `generateValidatedRecommendations()` so **any** retrieval error (`index_missing`, `index_model_mismatch`, `embed_failed`, empty vector, etc.) logs a scrubbed structured `rag_fallback` warning and falls back to the plain-LLM flow with `retrievalFallback: true` and normalized `retrievalFallbackReason`.
  - Added `X-Request-Id` (`crypto.randomUUID()`) and structured JSON logs on `/api/recommend` (`requestId`, `category`, `status`, `retrievalHits`, `retrievalFallback`, `fallbackReason`, `latencyMs`).
  - Hardened `generateWithSchema()` repair JSON parsing and `sendError()` so final LLM/validation failures return clean JSON with `retryable` flag and `requestId` instead of crashing; added Express malformed-JSON 400 middleware; added `createApp(deps)` factory and `isMainModule()` guard.
- **`test_suite.mjs`**: Added `[Test 7]` covering simulated embedding 429 failure, empty vector, `index_model_mismatch`, in-process Express `/api/recommend` 200 fallback and 503 retryable JSON error responses, and `scrubKey` verification.

### Test & Lint Results
- `npm test`: **PASSED** (Tests 1–7 passed).
- `npm run lint`: **PASSED** (0 errors, 1 pre-existing warning in `src/pages/SavedPage.jsx:96`).

