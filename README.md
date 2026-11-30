# AI Personalized Recommendation Generator

React + Vite frontend with a small Node/Express backend that calls Gemini (swappable via `server/llm.js`) to generate Pakistan-focused recommendations for **Recipes**, **Fashion**, and **Travel**.

## Features

- Preference dropdowns plus free-text context (e.g. ingredients on hand)
- Strict JSON responses validated with Zod (retry once on failure)
- Loading skeletons, empty state, and error + retry
- Like / dislike / save (localStorage) with existing card UI

## Quick start

### 1. Install dependencies

```bash
npm install
cd server && npm install && cd ..
```

### 2. Configure the LLM key (server only)

```bash
cp server/.env.example server/.env
```

Edit `server/.env` and set `GEMINI_API_KEY`. Never put API keys in the frontend.

### 3. Run both processes

Terminal A (API):

```bash
npm run dev:server
```

Terminal B (UI):

```bash
npm run dev
```

Open the Vite URL. The frontend proxies `/api` to `http://localhost:3001`.

## How to test

1. Start server + client as above.
2. Choose Recipes, set preferences, add free text like `ghar mein chicken, chawal, dahi hai, 4 log, spicy kuch banao`, then Generate.
3. Confirm skeletons → three cards → expand, like/dislike/save.
4. Stop the server and Generate again → error banner with **Retry**.
5. Optional unit checks: `npm test`

## Project layout

```
ishmal-project/
├── server/
│   ├── index.js          # Express POST /api/recommend
│   ├── llm.js            # Gemini (switch providers here)
│   ├── schemas.js        # Zod schemas
│   ├── prompt.js         # Pakistani-context prompts
│   └── .env.example
├── src/
│   ├── services/aiService.js
│   ├── pages/HomePage.jsx
│   └── components/...
└── vite.config.js        # /api → localhost:3001
```

## Switching LLM providers

Edit `server/llm.js` and set `LLM_PROVIDER` in `server/.env`. Gemini is the default.

## Recipe RAG (Phase 3)

1. Fill prices later in `data/ingredient_prices.json` (`priceRs` starts as `null`).
2. Build the local embedding index (needs `GEMINI_API_KEY`, ~40s):

```bash
npm run build:index
```

Set `GEMINI_EMBED_MODEL=gemini-embedding-001` in `server/.env` (required for this key). Index is gitignored: `data/recipes.index.json`. Retrieval refuses an index built with a different model.

3. Recipes recommendations retrieve top corpus matches, adapt via the LLM, and compute cost in code (never guessed by the model).
