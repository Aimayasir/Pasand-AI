# Pasand AI — Aap ki pasand, AI ki samajh.

> **آپ کی پسند، AI کی سمجھ**

Personalized Pakistani recipes, fashion and travel recommendations — powered by the Google Gemini API, grounded retrieval, weekly meal planning, multilingual chat (Pasand Assistant), and a multi-tenant B2B API.

---

## ✨ Features

- **Authentication & Security**:
  - Full Registration, Login, Logout, and Forgot/Reset Password flows.
  - Password hashing with `bcryptjs`, JWT authentication stored in HTTP-only cookies, double-submit CSRF protection, input sanitization, and sliding-window rate limiting.
- **3-Step Onboarding & Profile Management**:
  - Interactive onboarding wizard capturing dietary habits, spice tolerance, allergen hard-filters, fashion aesthetics, and travel interests.
  - Dedicated Profile & Settings page to update preferences, change passwords, or permanently delete your account.
- **Interactive Dashboard & Analytics**:
  - Responsive collapsible sidebar + top bar with light/dark mode toggle.
  - Real-time KPIs (total generated, saved favorites, top category, last activity).
  - Interactive **Chart.js** visualizations (Doughnut category distribution & 7-day activity line chart).
  - Quick Generate panel and "Recommended for You Today" showcase.
- **Grounded Recommendation Engine**:
  - **Recipes**: Deterministic SQLite scorer filters and ranks 304 authentic Pakistani dishes against diet, spice, time, and allergens before sending ONLY top-10 candidates to Gemini (`responseSchema` JSON). Includes a dynamic **Serving Scaler**, **Shopping List** exporter, and mandatory **Allergy Disclaimer**.
  - **Fashion & Travel**: Context-aware Gemini styling and Pakistan expedition planning with structured outfits, color palettes, day-by-day itineraries, and packing checklists.
  - **Feedback Loop**: Like/Dislike buttons on every card to continuously refine future scoring.
- **Favorites, History & Shopping List**:
  - Dedicated Favorites page with category filters and search.
  - Full History timeline with one-click "Regenerate".
  - Interactive Recipe Shopping List with check/uncheck and clear-completed controls.

---

---

## 🗓️ Meal Planner and Plans

- **Weekly Meal Planner (`/planner`)**:
  - Generates a 7-day schedule (`Breakfast`, `Lunch`, `Dinner` — or `Sehri` and `Iftar` in **Ramadan** mode) using the deterministic recipe scorer and `data/pakistani_recipes.json` without consuming Gemini API calls per slot.
  - Supports **Occasion Modes** (`Normal`, `Ramadan`, `Eid`, `Guests Coming`), optional daily budget cap (PKR per serving), and family-size serving scaling.
  - Per-slot **Lock/Unlock**, **Swap** (next best match), and **Remove**, plus **Regenerate** keeping locked slots.
- **Smart Shopping List**:
  - Merges duplicate ingredients across the week's meal plan using `parseQuantity`, sums compatible units, groups items by category (`vegetables`, `meat`, `dairy`, `spices`, `pantry`), shows PKR estimate when prices exist (`estimate unavailable` otherwise), and supports **Print View** and **Share on WhatsApp** (`wa.me`).
- **Free During Beta (`PREMIUM_ENABLED=false` by default)**:
  - All features are **free for everyone during beta**: unlimited weekly meal plans, WhatsApp shopping list export, and up to 4 family allergy profiles (`/family`).
  - Fair-use protection for shared Gemini API quotas is configurable via `FAIR_USE_DAILY_AI_LIMIT` (default `30`/day) and `FAIR_USE_MAX_PER_MINUTE` (default `5`/min), plus an automatic 429 circuit breaker that serves local deterministic fallback results when Gemini is rate-limited.
  - Consumer billing/pricing code remains intact and can be re-enabled anytime by setting `PREMIUM_ENABLED=true`.
  - Includes a payment-provider abstraction (`Sandbox Mock Checkout` + placeholder adapters for `JazzCash` and `Easypaisa`). No real card data is stored.

---

## 🏢 B2B API & Multi-Tenant SaaS

- **Organizations & Team Roles (`/b2b`)**:
  - Multi-tenant `organizations`, `org_members` (`owner`, `admin`, `viewer`), `api_keys` (stored as SHA-256 hashes with visible prefix `pk_live_...`), `api_usage`, `org_catalog_items`, and `audit_logs`.
- **Public REST API (`/api/v1/recommend`)**:
  - Authenticated via `x-api-key` header with per-key rate limiting, monthly plan quotas (`Starter`, `Business`, `Enterprise` returning `429` + `Retry-After`), and CORS restricted to the organization's allowed domains.
  - Supports **Bring-Your-Own Catalog** (CSV/JSON upload with preview and Gemini vector embeddings) for strictly tenant-scoped retrieval, with optional fallback to the public Pakistani dataset.
- **Embeddable Widget (`/widget.js`)**:
  - Drop-in `<script src="/widget.js" data-key="PUBLIC_WIDGET_KEY"></script>` using a separate public widget key and `Origin` allow-list checks. Customizable color, logo, category, and language (English / Urdu RTL / Hinglish).
- **Developer Docs & Super-Admin (`/docs`, `/admin`)**:
  - Interactive Swagger UI at `/docs` (`/api/openapi.json`) and a Super-Admin panel at `/admin` to monitor org usage, suspend/enable orgs or keys, and export CSV usage reports (`/api/admin/usage/export`).

---

## 📸 Travel Images and Licensing

- **Verified Dataset (`data/travel_destinations.json`)**: Contains 81 Pakistani destinations (mountains, heritage, beaches, lakes, cities) across all provinces with coordinates, best season, budget tier, Wikipedia title, and `imageStatus: "needs_review"`.
- **Automated Fetcher (`npm run fetch:travel-images`)**: Fetches verified images from the Wikipedia REST summary API and author/license metadata from the Wikimedia Commons API, resizing and saving them locally to `public/images/travel/<id>.jpg` (served with `Cache-Control` headers under `/images/travel/`).
- **Grounded RAG & Zero AI-Invented URLs**: The Travel recommendation flow retrieves matching Pakistani destinations first, requires Gemini to reference a valid `destinationId`, strips any model-output image URLs, and attaches `imageUrl`, `imageCredit`, `imageLicense`, and `imageSourceUrl` strictly from the verified dataset. Destinations without a local verified photo display a clean gradient placeholder labeled `"no verified photo"`.
- **Dataset Validation (`npm run validate:travel`)**: Verifies 80+ unique IDs, valid coordinates, `wikipediaTitle`, and presence of every `imageFile` on disk.

---

## 🛠️ Tech Stack

- **Frontend**: React 19, Vite, Tailwind CSS v4, React Router v7, Lucide Icons, Chart.js
- **Backend**: Node.js (v22+/v24+), Express, Native `node:sqlite` (`DatabaseSync`), Zod validation, `bcryptjs`, JSON Web Tokens
- **AI / Retrieval**: Google Gemini (`@google/genai`), `gemini-embedding-001`, Grounded Top-10 Scoring & Cosine Similarity Vector Search

---

## 🏗️ System Architecture

```mermaid
flowchart TB
    subgraph Client ["React + Vite Frontend"]
        UI["Landing / Auth / Onboarding"]
        Dash["Dashboard & Chart.js Analytics"]
        Pages["Recipes / Fashion / Travel / Favorites / History"]
        APIClient["apiClient (CSRF + Cookies)"]
    end

    subgraph Server ["Node.js / Express Backend"]
        AuthMW["Auth (JWT) + CSRF + Rate Limiter + Sanitizer"]
        Routes["API Routes (/auth, /profile, /dashboard, /recipes, /recommend)"]
        Scorer["Grounded Recipe Scorer (Top-10 Filter & Allergen Screen)"]
        Cache["In-Memory Recommendation Cache (5m TTL)"]
        LLM["Gemini API (responseSchema Structured Output)"]
        DB[("SQLite Database (node:sqlite)")]
    end

    UI --> APIClient
    Dash --> APIClient
    Pages --> APIClient
    APIClient -->|HTTPS / JSON| AuthMW
    AuthMW --> Routes
    Routes --> Cache
    Routes --> Scorer
    Scorer --> DB
    Scorer -->|Top 10 Grounded Candidates| LLM
    Routes -->|Fashion & Travel Prompts| LLM
    Routes --> DB
```

---

## 📸 Screenshots

> _Placeholder: Add screenshots of the Landing Page, Dark Mode Dashboard with Chart.js graphs, and Grounded Recipe Card with Serving Scaler here._

- `[Landing Page]` — Hero section, 3 lifestyle pillars, and how-it-works guide.
- `[Dashboard]` — Stat cards, doughnut & line charts, Quick Generate, and recent activity.
- `[Recipes]` — Grounded Pakistani dishes with interactive serving scaler and shopping list integration.

---

## 🚀 Setup & Running Locally

### 1. Prerequisites
- **Node.js v22.5+** (or v24+) for built-in `node:sqlite` support.
- A Google Gemini API Key.

### 2. Installation
Clone the repository and install dependencies for both the root frontend and backend server:

```bash
npm install
npm install --prefix server
```

### 3. Environment Variables
Copy `server/.env.example` to `server/.env` and configure your keys:

```bash
cp server/.env.example server/.env
```

Edit `server/.env`:
```env
GEMINI_API_KEY=your_google_gemini_api_key_here
JWT_SECRET=your_long_random_jwt_secret
PORT=3001
```
*(Never commit `server/.env` or expose API keys in frontend code.)*

### 4. Start the Application (Single Command)
Run both the Express backend (port `3001`) and Vite frontend (port `5173`) with a single command:

```bash
npm start
```

On first startup, the backend automatically initializes the SQLite database (`server/data/app.db`) and seeds **115 authentic Pakistani recipes**.

Open your browser at **http://localhost:5173**.

---

## 🧪 Testing & Linting

Run the automated test suite (covering auth, onboarding, scorer, CSRF, rate limiting, caching, and RAG fallbacks):
```bash
npm test
```

Run the linter (`oxlint`):
```bash
npm run lint
```

Build for production:
```bash
npm run build
```

---

## 🖼️ Images and licensing

Pasand AI never asks the AI model to generate or invent external image URLs. All Travel, Recipe, and Fashion images are served locally from `public/images/` with attribution metadata stored in our datasets:

- **Travel**: `data/travel_destinations.json` + `npm run fetch:travel-images` + `npm run validate:travel` (Wikimedia Commons & Wikipedia REST summary API).
- **Recipes**: `data/recipe_images.json` (kept separate from `data/pakistani_recipes.json` so the embeddings index hash stays intact).
  - Fetch candidates (Wikimedia Commons, optional `PEXELS_API_KEY`, optional `UNSPLASH_ACCESS_KEY` in `server/.env`): `npm run fetch:recipe-images`
  - Review candidates side by side in `docs/image_review.html` and export `data/recipe_image_choices.json`.
  - Download & approve selected images: `npm run apply:recipe-images`
- **Fashion**: `data/fashion_catalog.json` (~40 Pakistani outfits & accessories).
  - Fetch candidates: `npm run fetch:fashion-images`
  - Review in `docs/image_review.html` and export `data/fashion_image_choices.json`.
  - Download & approve selected images: `npm run apply:fashion-images`
- **Local / User photos**: Drop `<id>.jpg` into `public/images/recipes/` or `public/images/fashion/` and run the corresponding `apply:*` script.
- **Validation**: `npm run validate:images` verifies that all approved entries have existing image files on disk and no duplicate IDs.

---

## 🚀 Growth features

1. **Cooking Mode (`/cook/:recipeId`)**:
   - Step-by-step full-screen view with large typography (`A-` / `A+`), keyboard navigation (`←`/`→`), Screen Wake Lock, and an interactive ingredient checklist with servings scaling.
   - Automatic duration detection in steps (`parseStepDurationMinutes`) with concurrent countdown timers and chime/vibration alerts.
   - On-demand AI translation (`POST /api/recipes/:id/translate`) cached in SQLite (`recipe_translations`) for English, Urdu (RTL), and Hinglish, plus Web Speech voice commands (`next`, `back`, `repeat`, `start timer`, `agla`, `peechay`, `dobara`) and Read Aloud (`speechSynthesis`).
2. **Chatbot Voice Input**:
   - Browser-native `SpeechRecognition` microphone button inside `ChatbotWidget` supporting English (`en-US`), Urdu (`ur-PK`), and Hinglish (`en-IN`), with live interim transcripts and zero server audio storage.
3. **Branded Share Cards & Public Pages (`/s/:token`)**:
   - Client-side Canvas API generator (`1080×1080` square and `1080×1920` story PNGs) with Urdu RTL (`Noto Nastaliq Urdu`) support, WhatsApp sharing, Web Share API, and revocable public share links (`POST /api/share`, `DELETE /api/share/:token`, `GET /s/:token` with Open Graph/Twitter meta tags).
4. **Referral Program (`/referrals` & `/register?ref=CODE`)**:
   - Unique referral codes (`referral_codes`), abuse checks (self-referral and same-IP blocking), max 10 rewards cap, and idempotent 7-day Premium rewards (`grantPremiumDays`) when a referred friend completes onboarding and generates their first recommendation.

---

## 🛒 Grocery links

Pasand AI's Shopping List connects ingredients to Pakistani grocery stores and local kiryana shops without scraping or automated ordering:

- **Store Config**: `data/grocery_stores.json` (Metro Online, Naheed, Krave Mart, Carrefour Pakistan, Al-Fatah, GrocerApp, dMart Daraz, pandamart) with city filtering and `npm run validate:stores`.
- **Practical Buying Units**: `data/pack_sizes.json` rounds recipe amounts (`cups`, `tbsp`, `pieces`, `g`) into realistic purchase packs (`1 kg`, `1 dozen`, `1 liter`).
- **Kiryana WhatsApp Order**: Save your local shop's name and WhatsApp number in Profile & Settings, then preview/edit a formatted order in English, Roman Urdu, or Urdu before opening `wa.me`.
- **Privacy & Affiliates**: Affiliate templates are empty/disabled by default (disclosed when active), and users can opt out of hashed outbound click analytics (`outbound_clicks`) in Settings.
- **Super-Admin Config**: Super-admins can enable/disable stores and update URL templates in `/admin`.

---

## 🎬 Recipe videos

Pasand AI never lets Gemini invent YouTube URLs or video IDs. All verified video embeds use `youtube-nocookie.com/embed/<videoId>` from `data/recipe_videos.json`:

1. **Setup**: Add `YOUTUBE_API_KEY` to `server/.env` (optional; if omitted, fetch/check scripts skip gracefully and cards fall back to `"Search on YouTube"`).
2. **Preferred Channels**: Customize `data/preferred_channels.json` to rank Pakistani cooking channels first.
3. **Fetch Candidates in Batches**:
   ```bash
   npm run fetch:recipe-videos -- --limit 20 --offset 0
   ```
4. **Review & Apply**: Open `docs/video_review.html`, choose candidates, export `data/recipe_video_choices.json`, and run `npm run apply:recipe-videos`.
5. **Health Check**: Run `npm run check:recipe-videos` to re-verify approved videos (`videos.list`, 1 quota unit per 50 IDs) and flag removed/non-embeddable videos as `needs_review`.
6. **Quota Note**: YouTube Data API v3 projects start with a default daily quota (check Google's current YouTube Data API quota documentation; `search.list` costs 100 units per call while `videos.list` costs 1 unit per call). Always use `--limit` and `--offset` to stay within your daily allowance.

---

## 👗 Fashion brand links

Pasand AI connects outfit recommendations to Pakistani fashion brands without letting Gemini invent shopping URLs:

- **Brand Config (`data/fashion_brands.json`)**: Contains 18 Pakistani clothing and footwear brands (Khaadi, Sapphire, Gul Ahmed, Alkaram Studio, Nishat Linen, Sana Safinaz, Maria B., Bonanza Satrangi, J., Outfitters, Breakout, Limelight, Edenrobe, Cross Stitch, Zellbury, Stylo, Borjan, Service). Run `npm run validate:brands` to verify HTTPS `{query}` templates and list unverified brands.
- **Unverified Link Gate (`ALLOW_UNVERIFIED_BRAND_LINKS`)**: Defaults to `true` in development and `false` in production so unverified brand URLs are never shown in production until manually checked and marked `verified: true`.
- **Exact Product Support (`data/brand_products.json`)**: When an approved product entry exists for a `catalogItemId` and `brandId`, cards show `"View this item at <Brand>"`; otherwise they show `"Find at <Brand>"` linking to the brand's search page.
- **Preferences, Tracking & Admin**: Users can select preferred brands in Profile & Settings, outbound clicks are logged in `outbound_clicks` (respecting opt-out), and super-admins can edit/verify brands, test links, and manage exact product links in `/admin`.

---

## 🧭 Travel agencies

Pasand AI connects travelers with manually curated Pakistani tour agencies without inventing agency data:

- **Agency Config (`data/travel_agencies.json`)**: Stores agencies with `regionsServed`, `specialties`, `priceTier`, `tourismLicenseInfo`, `verificationStatus` (`verified` | `unverified`), `sponsored`, `enabled`, and `exampleOnly` (hidden automatically when `NODE_ENV=production`). Run `npm run validate:agencies` to validate URLs, phone formats, and production readiness.
- **Matching & Disclaimer**: Selects up to 3 region-matching agencies (verified ranked first, sponsored labeled `"Sponsored"`). When no agency covers a region, cards offer `"Notify me when agencies are available"`. Every card shows: *"Pasand AI only connects you with listed agencies. Please verify the agency's license, reviews and terms before paying."*
- **Quote Inquiries & Privacy (`travel_leads`)**: Requires explicit user consent, validates with Zod + honeypot spam protection, rate-limits to 3 inquiries/day per user, sends email alerts via the mail abstraction, and lets users view/delete their inquiries in **Profile & Settings**.
- **Agency Portal, Analytics & Admin**: Travel B2B organization owners can manage leads in `/b2b`; super-admins can verify/enable/add agencies, inspect views/clicks/inquiries (`outbound_clicks` + `travel_leads`), and export leads CSV in `/admin`.

---

## 📱 Mobile app (Capacitor Android)

Pasand AI wraps the React + Vite frontend in **Capacitor** (`appId: com.aimayasir.pasandai`, `appName: "Pasand AI"`, `webDir: dist`):

### Prerequisites
- **Node.js 22+** and **Android Studio** (with Android SDK & Platform Tools)
- **JDK 17+** (included with Android Studio)

### Build & Sync
1. Set your Render backend URL at build time (leave unset for web relative URLs):
   ```bash
   VITE_API_URL=https://pasand-ai.onrender.com npm run cap:sync
   ```
2. Open the native project in Android Studio:
   ```bash
   npm run cap:android
   ```

### Generating Debug APK & Release AAB
- **Debug APK**: In Android Studio choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run `./gradlew assembleDebug` inside `android/`).
- **Release AAB (Google Play)**:
  1. Generate a signing keystore outside the repo (`keytool -genkey -v -keystore pasand-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias pasand`).
  2. Never commit `*.jks`, `*.keystore`, or `keystore.properties` (already listed in `.gitignore`).
  3. In Android Studio choose **Build → Generate Signed Bundle / APK → Android App Bundle**, select your keystore, and build `app-release.aab`.

### Google Play Privacy Policy Checklist
- Disclose account data collected (`name`, `email`, lifestyle preferences, optional travel quote inquiries).
- State that travel quote inquiries are shared with an agency **only** when the user ticks the explicit consent checkbox.
- Disclose optional hashed outbound store/brand/agency click analytics (`outbound_clicks`) and the Settings opt-out toggle.
- Provide account deletion instructions (available in-app via **Profile & Settings → Danger Zone → Permanently Delete My Account**).
- Note that mobile auth tokens are stored securely on-device via `@capacitor/preferences` and sent over HTTPS.
