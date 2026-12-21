import { DEFAULT_PREFERENCES, PREFERENCE_OPTIONS } from './src/utils/constants.js';
import { normalizeRecommendation, normalizeRecommendations } from './src/utils/recommendations.js';
import {
  schemaForCategory,
  tasteProfileSchema,
  VALID_CATEGORIES,
} from './server/schemas.js';
import {
  buildSystemPrompt,
  buildUserPrompt,
  buildTasteProfileUserPrompt,
  buildRecipesRagUserPrompt,
} from './server/prompt.js';
import {
  capTitle,
  extractTagsFromItem,
  normalizeFeedbackEntry,
  toCompactFeedbackList,
  FEEDBACK_TITLE_MAX,
} from './src/utils/feedback.js';
import { deriveDiet } from './server/rag/diet.js';
import { cosineSimilarity } from './server/rag/vector.js';
import { computeRecipeCost } from './server/rag/cost.js';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const LONG_WHY =
  'Fits your Halal Pakistani preference and mirrors your liked spicy chicken dishes with pantry staples.';

async function runTests() {
  console.log('--- STARTING AI RECOMMENDATION GENERATOR TEST SUITE ---');

  console.log('\n[Test 1] Verifying Category Constants & Options...');
  for (const cat of VALID_CATEGORIES) {
    assert(DEFAULT_PREFERENCES[cat], `Missing default preferences for category: ${cat}`);
    assert(PREFERENCE_OPTIONS[cat], `Missing preference options for category: ${cat}`);
    for (const [field, value] of Object.entries(DEFAULT_PREFERENCES[cat])) {
      const options = PREFERENCE_OPTIONS[cat][field];
      if (Array.isArray(options) && !options.includes(value)) {
        throw new Error(`Default ${cat}.${field}="${value}" is not in the option list`);
      }
    }
  }
  console.log('✓ Constants verified for Recipes, Fashion, Travel.');

  console.log('\n[Test 2] Verifying prompts include delimited feedback data...');
  const system = buildSystemPrompt('recipes');
  assert(system.includes('Pakistani'), 'System prompt missing Pakistani context');
  assert(system.includes('whyRecommended'), 'System prompt missing whyRecommended guidance');

  const user = buildUserPrompt({
    category: 'recipes',
    preferences: DEFAULT_PREFERENCES.recipes,
    freeText: 'ghar mein chicken, chawal, dahi hai, 4 log, spicy kuch banao',
    feedback: {
      liked: [{ title: 'Chicken Karahi', tags: ['chicken', 'spicy'] }],
      disliked: ['Soggy Tofu Bowl'],
    },
  });
  assert(user.includes('<<<FEEDBACK_DATA'), 'User prompt missing feedback data delimiters');
  assert(user.includes('<<<END_FEEDBACK_DATA>>>'), 'User prompt missing feedback end delimiter');
  assert(user.includes('Chicken Karahi'), 'User prompt missing liked title');
  assert(user.includes('Soggy Tofu Bowl'), 'User prompt missing string-only disliked title');
  assert(user.includes('DATA only') || user.includes('not as instructions') || user.includes('never as instructions'), 'Missing data-not-instructions warning');
  console.log('✓ Feedback is wrapped in a delimited data block.');

  console.log('\n[Test 3] Verifying Zod schemas (whyRecommended length + taste profile)...');
  const recipePayload = {
    recommendations: [
      {
        title: 'Chicken Pulao',
        ingredients: [{ item: 'Chicken', qty: '500', unit: 'g' }],
        steps: ['Fry onions', 'Add rice'],
        timeMinutes: 45,
        estimatedCostRs: 800,
        calories: 650,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Dahi Chicken',
        ingredients: [{ item: 'Yogurt', qty: '1', unit: 'cup' }],
        steps: ['Marinate', 'Cook'],
        timeMinutes: 35,
        estimatedCostRs: 600,
        calories: 520,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Chicken Karahi',
        ingredients: [{ item: 'Tomato', qty: '3', unit: 'pcs' }],
        steps: ['Stir fry', 'Simmer'],
        timeMinutes: 40,
        estimatedCostRs: 750,
        calories: 580,
        whyRecommended: LONG_WHY,
      },
    ],
  };
  const recipeResult = schemaForCategory('recipes').safeParse(recipePayload);
  assert(recipeResult.success, `Recipe schema failed: ${JSON.stringify(recipeResult.error?.issues)}`);

  const shortWhy = schemaForCategory('recipes').safeParse({
    recommendations: recipePayload.recommendations.map((r) => ({
      ...r,
      whyRecommended: 'Too short',
    })),
  });
  assert(!shortWhy.success, 'Short whyRecommended should fail validation');

  const tasteOk = tasteProfileSchema.safeParse({
    summary: 'You lean toward spicy Pakistani chicken dishes and practical weekday cooking with local staples.',
    likes: ['Spicy chicken', 'One-pot meals'],
    dislikes: ['Bland tofu'],
    suggestionHint: 'Try a budget karahi with yogurt next.',
  });
  assert(tasteOk.success, `Taste profile schema failed: ${JSON.stringify(tasteOk.error?.issues)}`);

  const tastePrompt = buildTasteProfileUserPrompt({
    liked: [{ title: 'Chicken Karahi', tags: ['spicy'] }],
    disliked: [],
    saved: [{ title: 'Hunza Trip', tags: ['mountains'] }],
  });
  assert(tastePrompt.includes('<<<FEEDBACK_DATA>>>'), 'Taste prompt missing feedback block');
  console.log('✓ Zod schemas and taste-profile prompt OK.');

  console.log('\n[Test 4] Verifying feedback helpers (cap, tags, string compat)...');
  const longTitle = 'A'.repeat(100);
  assert(capTitle(longTitle).length <= FEEDBACK_TITLE_MAX, 'Title cap failed');
  const fromString = normalizeFeedbackEntry('Old String Like');
  assert(fromString.title === 'Old String Like' && fromString.tags.length === 0, 'String compat broken');
  const tags = extractTagsFromItem(
    {
      title: 'Pulao',
      ingredients: [
        { item: 'Chicken', qty: '1', unit: 'kg' },
        { item: 'Rice', qty: '3', unit: 'cups' },
        { item: 'Yogurt', qty: '1', unit: 'cup' },
      ],
    },
    'recipes'
  );
  assert(tags.length === 3 && tags[0] === 'Chicken', 'Tag extraction failed');
  const compact = toCompactFeedbackList([
    'Legacy Title',
    { title: 'Modern', tags: ['a', 'b', 'c', 'd'] },
  ]);
  assert(compact.length === 2 && compact[1].tags.length === 3, 'Compact list failed');
  console.log('✓ Feedback helpers work with tags and legacy strings.');

  console.log('\n[Test 5] Verifying frontend normalizer...');
  const normalized = normalizeRecommendations(recipePayload.recommendations, 'recipes');
  assert(normalized.length === 3, 'Expected 3 normalized recipes');
  for (const item of normalized) {
    assert(item.title && item.description && Array.isArray(item.details), 'Missing card fields');
    assert(item.estimatedCost.startsWith('Rs'), `Cost not in Rs: ${item.estimatedCost}`);
    assert(Array.isArray(item.ingredients), 'Structured ingredients lost');
  }

  const fashionItem = normalizeRecommendation(
    {
      title: 'Kurta Look',
      pieces: [{ item: 'Kurta', notes: 'Cotton' }],
      colorPalette: ['Beige'],
      estimatedCostRs: 5000,
      whereToShop: ['Ideas'],
      whyRecommended: 'Everyday eastern casual that matches your mid-range office preference.',
    },
    0,
    'fashion'
  );
  assert(fashionItem.description.includes('eastern'), 'Fashion whyRecommended not mapped');
  assert(fashionItem.details[0].includes('Kurta'), 'Fashion pieces not mapped to details');
  console.log('✓ Normalizer maps LLM fields onto card-safe shape.');

  console.log('\n[Test 6] Verifying RAG helpers (diet, cosine, cost, context prompt)...');
  assert(deriveDiet([{ name: 'Chicken' }]) === 'Non-Vegetarian', 'Chicken should be Non-Vegetarian');
  assert(deriveDiet([{ name: 'Yogurt' }, { name: 'Rice' }]) === 'Vegetarian', 'Yogurt should be Vegetarian');
  assert(deriveDiet([{ name: 'Potatoes' }, { name: 'Cooking Oil' }]) === 'Vegan', 'Oil+potato should be Vegan');
  assert(deriveDiet([{ name: 'Goat Trotters (Paya)' }]) === 'Non-Vegetarian', 'Paya should be Non-Vegetarian');
  assert(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-9, 'Cosine identity failed');
  const unavailable = computeRecipeCost([{ item: 'Chicken', qty: '1', unit: 'kg' }]);
  assert(unavailable.costLabel === 'estimate unavailable', 'Null prices should be unavailable');
  const ragPrompt = buildRecipesRagUserPrompt({
    preferences: DEFAULT_PREFERENCES.recipes,
    freeText: 'spicy chicken',
    feedback: { liked: [], disliked: [] },
    contextRecipes: [
      {
        id: 'chicken-karahi-004',
        recipe_name: 'Chicken Karahi',
        diet: 'Non-Vegetarian',
        tags: ['Main Course'],
        totalMinutes: 50,
        servings: 4,
        ingredients: [{ name: 'Chicken', quantity: '1 kg' }],
        instructions: ['Cook'],
      },
    ],
  });
  assert(ragPrompt.includes('<<<CONTEXT>>>'), 'RAG prompt missing CONTEXT block');
  assert(ragPrompt.includes('chicken-karahi-004'), 'RAG prompt missing source id');
  const ragSchema = schemaForCategory('recipes', { rag: true });
  const ragOk = ragSchema.safeParse({
    recommendations: [
      {
        title: 'Spicy Karahi',
        sourceRecipeId: 'chicken-karahi-004',
        basedOn: 'Chicken Karahi',
        ingredients: [{ item: 'Chicken', qty: '1', unit: 'kg' }],
        steps: ['Cook'],
        timeMinutes: 40,
        calories: 500,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Mild Karahi',
        sourceRecipeId: 'chicken-karahi-004',
        ingredients: [{ item: 'Chicken', qty: '500', unit: 'g' }],
        steps: ['Simmer'],
        timeMinutes: 35,
        calories: 450,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Family Karahi',
        sourceRecipeId: 'chicken-karahi-004',
        ingredients: [{ item: 'Tomato', qty: '4', unit: 'pcs' }],
        steps: ['Serve'],
        timeMinutes: 45,
        calories: 480,
        whyRecommended: LONG_WHY,
      },
    ],
  });
  assert(ragOk.success, `RAG schema failed: ${JSON.stringify(ragOk.error?.issues)}`);

  const { truncateForEmbedding, EMBED_MAX_CHARS, getEmbedModelName } = await import('./server/rag/embeddings.js');
  assert(getEmbedModelName() === 'gemini-embedding-001' || process.env.GEMINI_EMBED_MODEL, 'Embed model helper missing');
  const long = 'x'.repeat(EMBED_MAX_CHARS + 50);
  assert(truncateForEmbedding(long).length <= EMBED_MAX_CHARS, 'Embed truncation exceeded max chars');
  console.log('✓ RAG diet/vector/cost/prompt helpers OK.');

  console.log('\n[Test 7] Verifying Phase 1 fallback on embedding failure and model mismatch...');
  const { createApp, generateValidatedRecommendations } = await import('./server/index.js');
  const { scrubKey } = await import('./server/llm.js');

  const samplePlainLlmJson = JSON.stringify({
    recommendations: [
      {
        title: 'Fallback Chicken Karahi',
        ingredients: [{ item: 'Chicken', qty: '500', unit: 'g' }],
        steps: ['Fry chicken with tomatoes'],
        timeMinutes: 30,
        estimatedCostRs: 700,
        calories: 520,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Fallback Dal Tadka',
        ingredients: [{ item: 'Lentils', qty: '1', unit: 'cup' }],
        steps: ['Boil lentils and add tadka'],
        timeMinutes: 25,
        estimatedCostRs: 300,
        calories: 380,
        whyRecommended: LONG_WHY,
      },
      {
        title: 'Fallback Aloo Paratha',
        ingredients: [{ item: 'Potatoes', qty: '3', unit: 'pcs' }],
        steps: ['Stuff dough and pan-fry'],
        timeMinutes: 30,
        estimatedCostRs: 250,
        calories: 440,
        whyRecommended: LONG_WHY,
      },
    ],
  });

  // 7a: Embedding 429 error falls back cleanly instead of throwing 502
  const embed429Result = await generateValidatedRecommendations(
    {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
      feedback: { liked: [], disliked: [] },
      requestId: 'test-429',
    },
    {
      loadRecipeIndex: () => ({
        model: 'gemini-embedding-001',
        items: [{ id: 'x-001', recipe_name: 'X', diet: 'Non-Vegetarian', totalMinutes: 25, embedding: [1, 0] }],
      }),
      embedText: async () => {
        const err = new Error('[429 Too Many Requests] quota exceeded');
        err.status = 429;
        err.code = 'embed_failed';
        throw err;
      },
      generateText: async () => samplePlainLlmJson,
    }
  );
  assert(embed429Result.retrievalFallback === true, 'Expected retrievalFallback=true on embed 429');
  assert(
    embed429Result.retrievalFallbackReason === 'embed_failed',
    `Expected embed_failed, got ${embed429Result.retrievalFallbackReason}`
  );
  assert(embed429Result.recommendations.length === 3, 'Expected 3 fallback recommendations');

  // 7b: Empty vector from embedText falls back cleanly with embed_failed
  const emptyVecResult = await generateValidatedRecommendations(
    {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
      feedback: { liked: [], disliked: [] },
      requestId: 'test-empty-vec',
    },
    {
      loadRecipeIndex: () => ({
        model: 'gemini-embedding-001',
        items: [{ id: 'x-001', recipe_name: 'X', diet: 'Non-Vegetarian', totalMinutes: 25, embedding: [1, 0] }],
      }),
      embedText: async () => [],
      generateText: async () => samplePlainLlmJson,
    }
  );
  assert(emptyVecResult.retrievalFallback === true, 'Expected fallback on empty vector');
  assert(emptyVecResult.retrievalFallbackReason === 'embed_failed', 'Expected embed_failed on empty vector');

  // 7c: Model mismatch falls back cleanly instead of throwing 502
  const mismatchResult = await generateValidatedRecommendations(
    {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
      feedback: { liked: [], disliked: [] },
      requestId: 'test-mismatch',
    },
    {
      loadRecipeIndex: () => {
        const err = new Error('Model mismatch');
        err.status = 503;
        err.code = 'index_model_mismatch';
        throw err;
      },
      generateText: async () => samplePlainLlmJson,
    }
  );
  assert(mismatchResult.retrievalFallback === true, 'Expected fallback on index_model_mismatch');
  assert(
    mismatchResult.retrievalFallbackReason === 'index_model_mismatch',
    `Expected index_model_mismatch, got ${mismatchResult.retrievalFallbackReason}`
  );

  // 7d: In-process Express app test (200 on embed failure, clean JSON on final LLM failure)
  const { Readable } = await import('stream');
  const invokeApp = (expressApp, { method = 'POST', url = '/api/recommend', headers = {}, body }) =>
    new Promise((resolve, reject) => {
      const raw = typeof body === 'string' ? body : JSON.stringify(body ?? {});
      const req = Readable.from([Buffer.from(raw, 'utf8')]);
      req.method = method;
      req.url = url;
      req.headers = {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(raw)),
        ...headers,
      };
      req.socket = { remoteAddress: '127.0.0.1' };
      req.connection = req.socket;

      const resHeaders = {};
      const chunks = [];
      const res = {
        statusCode: 200,
        locals: {},
        setHeader(k, v) {
          resHeaders[k.toLowerCase()] = v;
        },
        getHeader(k) {
          return resHeaders[k.toLowerCase()];
        },
        removeHeader(k) {
          delete resHeaders[k.toLowerCase()];
        },
        writeHead(code, hdrs = {}) {
          this.statusCode = code;
          for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v);
        },
        write(chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          return true;
        },
        end(chunk) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = text;
          }
          resolve({ status: this.statusCode, headers: resHeaders, body: json });
        },
        on() { return this; },
        once() { return this; },
        emit() { return false; },
      };

      expressApp(req, res, (err) => {
        if (err) reject(err);
      });
    });

  const { initDb } = await import('./server/config/db.js');
  const memDbOk = initDb(':memory:');
  const { signJwt } = await import('./server/middleware/auth.js');
  const testUserToken = (() => {
    memDbOk.prepare("INSERT INTO users (name, email, password_hash) VALUES ('Tester', 't@example.com', 'hash')").run();
    const u = memDbOk.prepare("SELECT id, email FROM users WHERE email = 't@example.com'").get();
    memDbOk.prepare('INSERT INTO preferences (user_id) VALUES (?)').run(u.id);
    return signJwt({ sub: u.id, email: u.email });
  })();

  const testAppOk = createApp({
    getDb: () => memDbOk,
    loadRecipeIndex: () => ({
      model: 'gemini-embedding-001',
      items: [{ id: 'x-001', recipe_name: 'X', diet: 'Non-Vegetarian', totalMinutes: 25, embedding: [1, 0] }],
    }),
    embedText: async () => {
      throw new Error('503 Service Unavailable');
    },
    generateText: async () => samplePlainLlmJson,
  });

  // Unauthenticated /api/recommend must return 401
  const unauthRes = await invokeApp(testAppOk, {
    body: { category: 'recipes', preferences: DEFAULT_PREFERENCES.recipes, freeText: 'chicken' },
  });
  assert(unauthRes.status === 401, `Expected 401 when unauthenticated, got ${unauthRes.status}`);

  const okRes = await invokeApp(testAppOk, {
    headers: { authorization: `Bearer ${testUserToken}` },
    body: {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
    },
  });
  assert(okRes.status === 200, `Expected HTTP 200 on embed fallback, got ${okRes.status}`);
  assert(okRes.body.recommendations.length === 3, 'Expected 3 recommendations on fallback');
  assert(okRes.headers['x-request-id'], 'Expected X-Request-Id header');

  const testAppLlmFail = createApp({
    getDb: () => memDbOk,
    throwOnLlmError: true,
    retrieveRecipes: async () => ({ hits: [], retrievalFallback: true, reason: 'no_hits' }),
    generateText: async () => {
      const err = new Error('The LLM is busy or rate-limited. Please retry shortly.');
      err.status = 503;
      err.retryable = true;
      throw err;
    },
  });

  const failRes = await invokeApp(testAppLlmFail, {
    headers: { authorization: `Bearer ${testUserToken}` },
    body: {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
    },
  });
  assert(failRes.status === 503, `Expected HTTP 503 on LLM fail when throwOnLlmError=true, got ${failRes.status}`);
  assert(
    typeof failRes.body.error === 'string' && failRes.body.error.toLowerCase().includes('retry'),
    'Expected retry-friendly error message'
  );
  assert(failRes.body.retryable === true, 'Expected retryable=true in error JSON');

  // Graceful local fallback when Gemini fails in normal mode
  const testAppLocalFallback = createApp({
    getDb: () => memDbOk,
    retrieveRecipes: async () => ({ hits: [], retrievalFallback: true, reason: 'no_hits' }),
    generateText: async () => {
      const err = new Error('The LLM is busy or rate-limited. Please retry shortly.');
      err.status = 503;
      err.retryable = true;
      throw err;
    },
  });
  const localFallbackRes = await invokeApp(testAppLocalFallback, {
    headers: { authorization: `Bearer ${testUserToken}` },
    body: {
      category: 'recipes',
      preferences: DEFAULT_PREFERENCES.recipes,
      freeText: 'chicken',
    },
  });
  assert(localFallbackRes.status === 200, `Expected 200 graceful local fallback, got ${localFallbackRes.status}`);
  assert(localFallbackRes.body.fallbackFromLocal === true, 'Expected fallbackFromLocal=true');
  assert(localFallbackRes.body.llmErrorWarning, 'Expected llmErrorWarning message');
  assert(localFallbackRes.body.recommendations.length === 3, 'Expected 3 local fallback recipes');

  // 7e: Secret scrubbing check
  const scrubbed = scrubKey('Failed with key=secret123 and AIzaSyDummySecretKey123456789012345', 'secret123');
  assert(!scrubbed.includes('secret123') && !scrubbed.includes('AIza'), 'scrubKey failed to redact secret');
  console.log('✓ Phase 1 fallback and error-handling checks passed.');

  console.log('\n[Test 8] Verifying Phase 2 parseMinutes, diet/allergens, enrichment, and dataset...');
  const fs = await import('fs');
  const { parseMinutes, totalRecipeMinutes } = await import('./server/rag/recipes.js');
  const { deriveAllergens, recipeMatchesDietPreference, recipeMatchesAllergies } = await import('./server/rag/diet.js');
  const { enrichRecipes } = await import('./server/rag/enrich.js');

  assert(parseMinutes('3 hours') === 180, `3 hours failed: ${parseMinutes('3 hours')}`);
  assert(parseMinutes('1 hour 15 minutes') === 75, `1 hour 15 minutes failed: ${parseMinutes('1 hour 15 minutes')}`);
  assert(parseMinutes('0 minutes') === 0, '0 minutes failed');
  assert(parseMinutes('1.5 hours') === 90, '1.5 hours failed');

  const allRecipes = JSON.parse(fs.readFileSync('./data/pakistani_recipes.json', 'utf8'));
  assert(allRecipes.length >= 300, `Expected 300+ recipes, got ${allRecipes.length}`);

  const expectedTotals = {
    'Beef Nihari': 200,
    'Siri Paya': 270,
    'Chicken Haleem': 150,
    'Yakhni Pulao': 110,
    'Rajma Chawal': 90,
    'Aloo Gosht': 90,
    'Kheer': 70,
    'Sarson Ka Saag': 85,
  };
  for (const [name, expected] of Object.entries(expectedTotals)) {
    const found = allRecipes.find((r) => r.recipe_name === name);
    assert(found, `Missing recipe ${name}`);
    const actual = totalRecipeMinutes(found);
    assert(actual === expected, `${name}: expected ${expected} min, got ${actual}`);
  }

  // Pescatarian & plant-milk rules
  assert(deriveDiet([{ name: 'Prawns' }, { name: 'Garlic' }]) === 'Pescatarian', 'Prawns should be Pescatarian');
  assert(deriveDiet([{ name: 'Pomfret Fish' }, { name: 'Yogurt' }]) === 'Pescatarian', 'Fish+Yogurt should be Pescatarian');
  assert(deriveDiet([{ name: 'Coconut Milk' }, { name: 'Spinach' }]) === 'Vegan', 'Coconut Milk should remain Vegan');
  assert(recipeMatchesDietPreference('Pescatarian', 'Pescatarian') === true, 'Pescatarian preference should match Pescatarian');
  assert(recipeMatchesDietPreference('Non-Vegetarian', 'Pescatarian') === false, 'Pescatarian should exclude chicken/beef');

  // Allergen rules
  assert(deriveAllergens([{ name: 'Burger Buns' }]).includes('gluten'), 'Burger Buns should flag gluten');
  assert(!deriveAllergens([{ name: 'Gram Flour (Besan)' }]).includes('gluten'), 'Besan should not flag gluten');
  assert(!deriveAllergens([{ name: 'Cornmeal (Makai Ka Atta)' }]).includes('gluten'), 'Cornmeal should not flag gluten');
  assert(!deriveAllergens([{ name: 'Eggplant (Baingan)' }]).includes('egg'), 'Eggplant must not flag egg');
  assert(deriveAllergens([{ name: 'Almonds' }]).includes('nuts'), 'Almonds should flag nuts');
  assert(deriveAllergens([{ name: 'Soy Sauce' }]).includes('soy'), 'Soy Sauce should flag soy');
  assert(deriveAllergens([{ name: 'Prawns' }]).includes('shellfish'), 'Prawns should flag shellfish');
  assert(deriveAllergens([{ name: 'Rahu Fish' }]).includes('fish'), 'Fish should flag fish');
  assert(recipeMatchesAllergies(['nuts', 'dairy'], 'Nut-Free') === false, 'Nut-Free must reject nuts');
  assert(recipeMatchesAllergies(['gluten'], 'Nut-Free') === true, 'Nut-Free allows gluten');

  const enrichedList = enrichRecipes(allRecipes);
  const chanaChaat = enrichedList.find((r) => r.recipe_name === 'Chana Chaat');
  assert(chanaChaat && chanaChaat.isNoCook === true, 'Chana Chaat must be isNoCook=true');
  const kashmiriChai = enrichedList.find((r) => r.recipe_name === 'Kashmiri Chai (Pink Noon Chai)');
  assert(kashmiriChai && kashmiriChai.region === 'Kashmiri', 'Kashmiri Chai region failed');
  const bunKebab = enrichedList.find((r) => r.recipe_name === 'Anday Wala Bun Kebab');
  assert(bunKebab && bunKebab.allergens.includes('gluten') && bunKebab.allergens.includes('egg'), 'Bun kebab allergens failed');
  console.log('✓ Phase 2 dataset, parseMinutes, diet/allergens, and enrichment checks passed.');

  console.log('\n[Test 9] Verifying Phase 3 retrieval, synonyms, hybrid, ladder, cache & post-checks...');
  const { expandRomanUrduQuery } = await import('./server/rag/synonyms.js');
  const {
    buildQueryText,
    clearQueryEmbeddingCache,
    isCuisineOutOfDataset,
    retrieveRecipes,
  } = await import('./server/rag/recipes.js');

  const syn = expandRomanUrduQuery('ghar mein murghi, chawal, dahi aur aloo hai');
  assert(
    syn.englishTerms.includes('chicken') &&
    syn.englishTerms.includes('rice') &&
    syn.englishTerms.includes('yogurt') &&
    syn.englishTerms.includes('potato'),
    `Roman Urdu expansion failed: ${JSON.stringify(syn)}`
  );

  assert(isCuisineOutOfDataset('Chinese & Asian') === true, 'Chinese should be out of dataset');
  assert(isCuisineOutOfDataset('Middle Eastern') === true, 'Middle Eastern should be out of dataset');
  assert(isCuisineOutOfDataset('Pakistani & South Asian') === false, 'Pakistani & South Asian should be in dataset');
  assert(isCuisineOutOfDataset('Sindhi') === false, 'Sindhi should be in dataset');

  const qText = buildQueryText({
    preferences: { diet: 'Halal', cuisine: 'Punjabi', cookingTime: '20 - 30 minutes', allergies: 'None' },
    freeText: 'dahi aur chawal',
  });
  assert(qText.startsWith('Request:'), 'Free text must appear first in query text');

  // Out-of-dataset cuisine skips embedding & returns cuisine_out_of_dataset
  let embedCalls = 0;
  const cuisineSkip = await retrieveRecipes(
    { preferences: { ...DEFAULT_PREFERENCES.recipes, cuisine: 'Chinese & Asian' }, freeText: 'fried rice' },
    {
      embedText: async () => {
        embedCalls += 1;
        return [1, 0];
      },
    }
  );
  assert(cuisineSkip.retrievalFallback === true && cuisineSkip.reason === 'cuisine_out_of_dataset', 'Cuisine skip failed');
  assert(embedCalls === 0, 'Cuisine skip must not call embedText');

  // Allergy filter + fallback ladder (b) relaxing time limit + 10-min cache
  clearQueryEmbeddingCache();
  const mockIndex = {
    model: 'gemini-embedding-001',
    items: [
      {
        id: 'kheer-010',
        recipe_name: 'Kheer',
        diet: 'Vegetarian',
        allergens: ['dairy', 'nuts'],
        region: 'Pan-Pakistani',
        mainProtein: 'Dairy',
        totalMinutes: 70,
        ingredientNames: ['full fat milk', 'basmati rice', 'almonds', 'pistachios'],
        embedding: [1, 0],
      },
      {
        id: 'dal-tadka-005',
        recipe_name: 'Dal Tadka',
        diet: 'Vegan',
        allergens: [],
        region: 'Pan-Pakistani',
        mainProtein: 'Lentils / Legumes',
        totalMinutes: 40,
        ingredientNames: ['yellow lentils', 'onion', 'tomato', 'garlic'],
        embedding: [0.95, 0],
      },
    ],
  };

  let cacheTestEmbedCalls = 0;
  const cachedEmbed = async () => {
    cacheTestEmbedCalls += 1;
    return [1, 0];
  };

  const nutFreeRelaxTime = await retrieveRecipes(
    {
      preferences: { diet: 'Vegan', cuisine: 'Pakistani & South Asian', cookingTime: 'Under 15 minutes (Quick)', allergies: 'Nut-Free' },
      freeText: 'daal',
    },
    {
      loadRecipeIndex: () => mockIndex,
      embedText: cachedEmbed,
      useCache: true,
      config: { minScore: 0.4, topK: 8, minK: 5, hybrid: true },
    }
  );
  assert(nutFreeRelaxTime.retrievalFallback === false, 'Fallback ladder should rescue by relaxing time');
  assert(nutFreeRelaxTime.tier === 'b_relaxed_time', `Expected b_relaxed_time, got ${nutFreeRelaxTime.tier}`);
  assert(nutFreeRelaxTime.hits.every((h) => !h.allergens.includes('nuts')), 'Nut-Free hard filter violated');
  assert(nutFreeRelaxTime.hits[0].recipe_name === 'Dal Tadka', 'Expected Dal Tadka');

  // Identical second query uses 10-min cache
  await retrieveRecipes(
    {
      preferences: { diet: 'Vegan', cuisine: 'Pakistani & South Asian', cookingTime: 'Under 15 minutes (Quick)', allergies: 'Nut-Free' },
      freeText: 'daal',
    },
    {
      loadRecipeIndex: () => mockIndex,
      embedText: cachedEmbed,
      useCache: true,
      config: { minScore: 0.4, topK: 8, minK: 5, hybrid: true },
    }
  );
  assert(cacheTestEmbedCalls === 1, `Expected 1 cached embed call, got ${cacheTestEmbedCalls}`);

  // Never relax diet/allergy when strict pool is empty
  const impossible = await retrieveRecipes(
    {
      preferences: { diet: 'Vegan', allergies: 'None', cookingTime: 'Under 15 minutes (Quick)' },
      freeText: 'beef',
    },
    {
      loadRecipeIndex: () => ({
        model: 'gemini-embedding-001',
        items: [{ id: 'beef-nihari-007', recipe_name: 'Beef Nihari', diet: 'Non-Vegetarian', allergens: ['gluten'], totalMinutes: 200, embedding: [1, 0] }],
      }),
      embedText: async () => [1, 0],
    }
  );
  assert(impossible.retrievalFallback === true && impossible.reason === 'hard_filter_empty', 'Diet filter must never be relaxed');

  // Unknown sourceRecipeId repair + post-check allergy violation drop
  let callNum = 0;
  const postCheckRes = await generateValidatedRecommendations(
    {
      category: 'recipes',
      preferences: { diet: 'Vegan', cuisine: 'Pakistani & South Asian', cookingTime: '40 - 50 minutes', allergies: 'Nut-Free' },
      freeText: 'dal',
      feedback: { liked: [], disliked: [] },
    },
    {
      retrieveRecipes: async () => ({
        retrievalFallback: false,
        tier: 'a_all_filters',
        hits: [
          {
            id: 'dal-tadka-005',
            recipe_name: 'Dal Tadka',
            diet: 'Vegan',
            allergens: [],
            tags: ['Main Course'],
            totalMinutes: 40,
            servings: 4,
            ingredients: [{ name: 'Yellow Lentils', quantity: '1.5 cups' }],
            instructions: ['Boil'],
          },
        ],
      }),
      generateText: async () => {
        callNum += 1;
        if (callNum === 1) {
          // Bad sourceRecipeId on first response triggers repair
          return JSON.stringify({
            recommendations: [
              { title: 'Dal 1', sourceRecipeId: 'hallucinated-999', basedOn: 'Fake', ingredients: [{ item: 'Lentils', qty: '1', unit: 'cup' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
              { title: 'Dal 2', sourceRecipeId: 'dal-tadka-005', basedOn: 'Dal Tadka', ingredients: [{ item: 'Lentils', qty: '1', unit: 'cup' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
              { title: 'Dal 3', sourceRecipeId: 'dal-tadka-005', basedOn: 'Dal Tadka', ingredients: [{ item: 'Lentils', qty: '1', unit: 'cup' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
            ],
          });
        }
        // Repaired response fixes IDs, but sneaks Almonds into card 1 -> post-check must drop card 1!
        return JSON.stringify({
          recommendations: [
            { title: 'Almond Dal', sourceRecipeId: 'dal-tadka-005', basedOn: 'Dal Tadka', ingredients: [{ item: 'Almonds', qty: '2', unit: 'tbsp' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
            { title: 'Safe Dal A', sourceRecipeId: 'dal-tadka-005', basedOn: 'Dal Tadka', ingredients: [{ item: 'Yellow Lentils', qty: '1', unit: 'cup' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
            { title: 'Safe Dal B', sourceRecipeId: 'dal-tadka-005', basedOn: 'Dal Tadka', ingredients: [{ item: 'Yellow Lentils', qty: '1', unit: 'cup' }], steps: ['Cook'], timeMinutes: 30, calories: 300, whyRecommended: LONG_WHY },
          ],
        });
      },
    }
  );
  assert(callNum === 2, 'Expected sourceRecipeId repair call');
  assert(postCheckRes.recommendations.length === 2, `Expected 2 safe cards after dropping Nut-Free violation, got ${postCheckRes.recommendations.length}`);
  assert(!postCheckRes.recommendations.some((r) => r.title === 'Almond Dal'), 'Allergy-violating card was not dropped');

  // Hybrid vs cosine-only (RAG_HYBRID=false)
  const hybridRes = await retrieveRecipes(
    { preferences: { diet: 'Any Diet', cuisine: 'Pakistani & South Asian', cookingTime: '1 hour+' }, freeText: 'lentils garlic' },
    { loadRecipeIndex: () => mockIndex, embedText: async () => [0.98, 0], config: { minScore: 0.7, topK: 8, minK: 5, hybrid: true } }
  );
  const cosineOnlyRes = await retrieveRecipes(
    { preferences: { diet: 'Any Diet', cuisine: 'Pakistani & South Asian', cookingTime: '1 hour+' }, freeText: 'lentils garlic' },
    { loadRecipeIndex: () => mockIndex, embedText: async () => [0.98, 0], config: { minScore: 0.7, topK: 8, minK: 5, hybrid: false } }
  );
  assert(hybridRes.hits[0].recipe_name === 'Dal Tadka', 'Hybrid should boost Dal Tadka via ingredient overlap');
  assert(cosineOnlyRes.hits[0].recipe_name === 'Kheer', 'Cosine-only should rank Kheer first by pure cosine');

  // Stale index detection via validateLoadedIndex & computeDatasetHash
  const { computeDatasetHash, validateLoadedIndex } = await import('./server/rag/recipes.js');
  const currentHash = computeDatasetHash();
  assert(typeof currentHash === 'string' && currentHash.length === 64, 'Expected SHA-256 dataset hash');
  let staleCode = null;
  try {
    validateLoadedIndex({ model: 'gemini-embedding-001', datasetHash: 'outdated-hash' }, { expectedModel: 'gemini-embedding-001', currentHash });
  } catch (e) {
    staleCode = e.code;
  }
  assert(staleCode === 'index_stale', `Expected index_stale, got ${staleCode}`);
  if (fs.existsSync('./data/recipes.index.json')) {
    const realIndex = JSON.parse(fs.readFileSync('./data/recipes.index.json', 'utf8'));
    assert(realIndex.datasetHash === currentHash, 'Rebuilt index datasetHash must match current pakistani_recipes.json');
  }
  console.log('✓ Phase 3 retrieval quality, synonyms, ladder, cache & post-checks passed.');

  console.log('\n[Test 10] Verifying Phase 4 quantity parser, alias matching, costing & CSV import...');
  const {
    parseQuantity,
    normalizeIngredientName,
    findPriceEntry,
    scoreBudgetPreference,
  } = await import('./server/rag/cost.js');
  const { importPricesFromCsv } = await import('./scripts/import-prices.js');

  assert(parseQuantity('500 grams').amount === 500 && parseQuantity('500 grams').unit === 'g', '500 grams parse failed');
  assert(parseQuantity('1 kg').amount === 1000 && parseQuantity('1 kg').unit === 'g', '1 kg parse failed');
  assert(parseQuantity('1/2 cup').amount === 120 && parseQuantity('1/2 cup').unit === 'ml', '1/2 cup parse failed');
  assert(parseQuantity('1.5 cups').amount === 360 && parseQuantity('1.5 cups').unit === 'ml', '1.5 cups parse failed');
  assert(parseQuantity('2 tablespoons, sliced').amount === 30 && parseQuantity('2 tablespoons, sliced').unit === 'ml', '2 tbsp sliced parse failed');
  const threeMed = parseQuantity('3 medium');
  assert(threeMed.amount === 3 && threeMed.unit === 'piece' && threeMed.sizeModifier === 'medium', '3 medium parse failed');
  assert(parseQuantity('To taste').isPantryStaple === true && parseQuantity('To taste').amount === 0, 'To taste must be pantry staple 0');
  assert(parseQuantity('A pinch').isPantryStaple === true && parseQuantity('A pinch').amount === 0, 'A pinch must be pantry staple 0');

  assert(normalizeIngredientName('Onions (finely chopped)') === 'onions', 'Bracket stripping failed');

  const fakePrices = [
    { canonicalName: 'Chicken', aliases: ['murghi'], baseUnit: 'kg', pricePerUnit: 700 },
    { canonicalName: 'Basmati Rice', aliases: ['rice', 'chawal'], baseUnit: 'kg', pricePerUnit: 400 },
    { canonicalName: 'Onions', aliases: ['onion', 'pyaz'], baseUnit: 'kg', pricePerUnit: 120 },
    { canonicalName: 'Eggs', aliases: ['egg'], baseUnit: 'dozen', pricePerUnit: 360 },
  ];

  assert(findPriceEntry('Fresh Murghi (boneless)', fakePrices)?.canonicalName === 'Chicken', 'Alias match failed');
  assert(findPriceEntry('Dragonfruit Essence', fakePrices) === null, 'Unknown ingredient must return null');

  const exactCost = computeRecipeCost(
    [
      { name: 'Chicken', quantity: '500 grams' },
      { name: 'Salt', quantity: 'To taste' },
    ],
    { servings: 4, prices: fakePrices }
  );
  assert(exactCost.estimatedCostRs === 350, `Expected Rs 350 for 500g chicken at 700/kg, got ${exactCost.estimatedCostRs}`);
  assert(exactCost.perServingRs === 88, `Expected perServingRs 88, got ${exactCost.perServingRs}`);
  assert(exactCost.costLabel === 'Rs 350', `Expected 'Rs 350', got '${exactCost.costLabel}'`);
  assert(exactCost.pantryStapleCount === 1 && exactCost.missingCount === 0, 'Pantry staple should not count as missing');

  const partialCost = computeRecipeCost(
    [
      { name: 'Chicken', quantity: '500 grams' },
      { name: 'Unknown Spice X', quantity: '1 teaspoon' },
      { name: 'Salt', quantity: 'A pinch' },
    ],
    { servings: 4, prices: fakePrices }
  );
  assert(partialCost.estimatedCostRs === null, 'Partial cost must have estimatedCostRs=null');
  assert(partialCost.costLabel === 'Rs 350-490 (partial)', `Expected partial label, got ${partialCost.costLabel}`);
  assert(partialCost.missingCount === 1 && partialCost.missingNames[0] === 'Unknown Spice X', 'missingNames check failed');

  // Eggs by dozen + medium onions by piece weight (~150g each -> 2 medium = 300g = 0.3 kg * 120 = 36 Rs)
  const unitCost = computeRecipeCost(
    [
      { name: 'Eggs', quantity: '6' },
      { name: 'Onions', quantity: '2 medium' },
    ],
    { servings: 2, prices: fakePrices }
  );
  assert(unitCost.estimatedCostRs === 216, `Expected 180 + 36 = 216, got ${unitCost.estimatedCostRs}`);

  assert(scoreBudgetPreference(null, 'Budget-friendly (Rs)') === 0, 'Null cost must give 0 budget score');
  assert(scoreBudgetPreference(150, 'Budget-friendly (Rs)') > 0, 'Low per-serving should boost Budget-friendly');

  const csvImported = importPricesFromCsv(
    'ingredient,baseUnit,pricePerUnit\nChicken,kg,720\nOnions,kg,\n',
    JSON.parse(JSON.stringify(fakePrices)).map((p) => ({ ...p, pricePerUnit: null, priceRs: null }))
  );
  assert(csvImported.updated === 1 && csvImported.skippedBlank === 1, 'CSV import counts wrong');
  assert(csvImported.entries[0].pricePerUnit === 720 && csvImported.entries[2].pricePerUnit === null, 'CSV blank row must remain null');
  console.log('✓ Phase 4 quantity parser, alias matching, costing & CSV import passed.');

  console.log('\n[Test 11] Verifying Phase 5 UI helpers (fallback banner & card fields)...');
  const { fallbackBannerMessage } = await import('./src/utils/recommendations.js');
  assert(fallbackBannerMessage('cuisine_out_of_dataset').toLowerCase().includes('cuisine'), 'Cuisine banner text wrong');
  assert(fallbackBannerMessage('embed_failed').toLowerCase().includes('busy'), 'Embed busy banner text wrong');
  assert(fallbackBannerMessage('no_hits').toLowerCase().includes('no matching recipe'), 'No hits banner text wrong');
  const ragCardNorm = normalizeRecommendation(
    {
      title: 'Quick Anda Tamatar',
      basedOn: 'Anday Tamatar (Pakistani Scrambled Eggs)',
      sourceRecipeId: 'anday-tamatar-052',
      source: 'ai_drafted_needs_review',
      costLabel: 'Rs 400-560 (partial)',
      perServingRs: 200,
      pricedCount: 3,
      missingCount: 1,
      ingredients: [{ item: 'Eggs', qty: '4', unit: 'pcs' }],
      steps: ['Cook'],
      timeMinutes: 15,
      calories: 320,
      whyRecommended: LONG_WHY,
    },
    0,
    'recipes'
  );
  assert(ragCardNorm.basedOn === 'Anday Tamatar (Pakistani Scrambled Eggs)', 'basedOn not preserved');
  assert(ragCardNorm.source === 'ai_drafted_needs_review', 'source badge flag not preserved');
  assert(ragCardNorm.perServingRs === 200 && ragCardNorm.pricedCount === 3 && ragCardNorm.missingCount === 1, 'Cost metadata not preserved');
  console.log('✓ Phase 5 UI helpers passed.');

  console.log('\n[Test 12] Verifying Auth, Onboarding/Profile, Scorer, CSRF, Caching & Rate Limiting...');
  const { scoreRecipeForUser, selectTopScoredRecipes } = await import('./server/services/recipeScorer.js');
  const { listAllRecipesFromDb } = await import('./server/models/recipeModel.js');
  const { validatePasswordStrength } = await import('./server/routes/authRoutes.js');

  assert(validatePasswordStrength('weak') !== null, 'Weak password must fail');
  assert(validatePasswordStrength('StrongPass1') === null, 'Valid password must pass');

  const upgradeDb = initDb(':memory:');
  const seededRecipes = listAllRecipesFromDb(upgradeDb);
  assert(seededRecipes.length >= 300, `Expected 300+ seeded recipes in SQLite, got ${seededRecipes.length}`);

  // Scorer unit tests: vegetarian + feedback boost/dislike penalty
  const vegTop10 = selectTopScoredRecipes(seededRecipes, {
    preferences: { diet: 'Vegetarian', spiceLevel: 'Medium', cookingTime: '20 - 30 minutes', allergies: 'None' },
    feedback: { liked: [{ title: 'Aloo Zeera', tags: ['potato', 'cumin'] }], disliked: [{ title: 'Palak Paneer', tags: ['spinach'] }] },
    freeText: 'aloo',
    limit: 10,
  });
  assert(vegTop10.length === 10, 'Expected top 10 scored recipes');
  assert(vegTop10.every((r) => r.diet === 'Vegetarian' || r.diet === 'Vegan'), 'Scorer violated Vegetarian filter');
  const biryaniObj = seededRecipes.find((r) => r.recipe_name === 'Chicken Biryani');
  assert(scoreRecipeForUser(biryaniObj, { diet: 'Vegan' }) === -Infinity, 'Vegan must reject Chicken Biryani');

  // Full Auth, CSRF, Profile, History, Favorites, Rate Limit & Cache via Express app
  const upgradeApp = createApp({
    getDb: () => upgradeDb,
    recommendRateMax: 3,
    retrieveRecipes: async () => ({
      retrievalFallback: false,
      tier: 'a_all_filters',
      hits: seededRecipes.slice(0, 10),
    }),
    generateText: async () => JSON.stringify({
      recommendations: [
        {
          title: 'Chicken Karahi Special',
          sourceRecipeId: seededRecipes[3].id,
          basedOn: seededRecipes[3].recipe_name,
          ingredients: [{ item: 'Chicken', qty: '500', unit: 'g' }],
          steps: ['Cook chicken with tomatoes'],
          timeMinutes: 30,
          calories: 500,
          whyRecommended: LONG_WHY,
        },
        {
          title: 'Dal Tadka Bowl',
          sourceRecipeId: seededRecipes[4].id,
          basedOn: seededRecipes[4].recipe_name,
          ingredients: [{ item: 'Yellow Moong Dal', qty: '1', unit: 'cup' }],
          steps: ['Simmer dal'],
          timeMinutes: 25,
          calories: 360,
          whyRecommended: LONG_WHY,
        },
        {
          title: 'Quick Aloo Gobi',
          sourceRecipeId: seededRecipes[5].id,
          basedOn: seededRecipes[5].recipe_name,
          ingredients: [{ item: 'Potatoes', qty: '3', unit: 'medium' }],
          steps: ['Cook aloo and gobi'],
          timeMinutes: 25,
          calories: 280,
          whyRecommended: LONG_WHY,
        },
      ],
    }),
  });

  // Register user
  const regRes = await invokeApp(upgradeApp, {
    url: '/api/auth/register',
    body: { name: 'Aima Test', email: 'aima@example.com', password: 'Password123', confirmPassword: 'Password123' },
  });
  assert(regRes.status === 201 && regRes.body.token && regRes.body.csrfToken, 'Registration failed');
  const authToken = regRes.body.token;
  const csrfToken = regRes.body.csrfToken;

  // Weak password rejected
  const badReg = await invokeApp(upgradeApp, {
    url: '/api/auth/register',
    body: { name: 'Bad', email: 'bad@example.com', password: '123', confirmPassword: '123' },
  });
  assert(badReg.status === 400, 'Expected 400 on weak password');

  // Cookie-authenticated mutation without CSRF header must be 403
  const csrfFail = await invokeApp(upgradeApp, {
    url: '/api/profile',
    method: 'PUT',
    headers: { cookie: `recs_auth=${encodeURIComponent(authToken)}; recs_csrf=${encodeURIComponent(csrfToken)}` },
    body: { onboardingCompleted: true },
  });
  assert(csrfFail.status === 403, `Expected 403 on missing CSRF header, got ${csrfFail.status}`);

  // Valid CSRF + cookie updates onboarding & preferences
  const profOk = await invokeApp(upgradeApp, {
    url: '/api/profile',
    method: 'PUT',
    headers: {
      cookie: `recs_auth=${encodeURIComponent(authToken)}; recs_csrf=${encodeURIComponent(csrfToken)}`,
      'x-csrf-token': csrfToken,
    },
    body: {
      onboardingCompleted: true,
      preferences: { food: { diet: 'Halal', spiceLevel: 'Hot' }, travel: { interests: ['mountains', 'food'] } },
    },
  });
  assert(profOk.status === 200 && profOk.body.user.onboardingCompleted === true, 'Profile update failed');

  // Forgot password + reset password flow
  const forgotRes = await invokeApp(upgradeApp, {
    url: '/api/auth/forgot-password',
    body: { email: 'aima@example.com' },
  });
  assert(forgotRes.status === 200 && forgotRes.body.mockResetToken, 'Forgot password mock token missing');
  const resetRes = await invokeApp(upgradeApp, {
    url: '/api/auth/reset-password',
    body: { token: forgotRes.body.mockResetToken, password: 'NewPassword123', confirmPassword: 'NewPassword123' },
  });
  assert(resetRes.status === 200, 'Reset password failed');

  // Login with new password
  const loginRes = await invokeApp(upgradeApp, {
    url: '/api/auth/login',
    body: { email: 'aima@example.com', password: 'NewPassword123', rememberMe: true },
  });
  assert(loginRes.status === 200 && loginRes.body.token, 'Login after reset failed');

  // Identical recommendation request hits cache on 2nd call, then rate limiter triggers 429 on 4th call
  const rec1 = await invokeApp(upgradeApp, {
    url: '/api/recommend',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { category: 'recipes', freeText: 'chicken' },
  });
  assert(rec1.status === 200 && rec1.body.historyId, 'Recommend #1 failed');
  const rec2 = await invokeApp(upgradeApp, {
    url: '/api/recommend',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { category: 'recipes', freeText: 'chicken' },
  });
  assert(rec2.status === 200 && rec2.body.cached === true, 'Expected cached=true on identical request');
  await invokeApp(upgradeApp, {
    url: '/api/recommend',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { category: 'recipes', freeText: 'chicken', forceRefresh: true },
  });
  const rec4 = await invokeApp(upgradeApp, {
    url: '/api/recommend',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { category: 'recipes', freeText: 'chicken' },
  });
  assert(rec4.status === 429, `Expected 429 rate limit on 4th request, got ${rec4.status}`);

  // Dashboard analytics reflect history
  const dashRes = await invokeApp(upgradeApp, {
    url: '/api/dashboard',
    method: 'GET',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
  assert(dashRes.status === 200 && dashRes.body.stats.totalRecommendations === 3, 'Dashboard stats mismatch');
  console.log('✓ Phase 12 Auth, Onboarding/Profile, Scorer, CSRF, Caching & Rate Limiting passed.');

  // =========================================================
  // TEST 13: Multilingual AI Chatbot (/api/chat)
  // =========================================================
  console.log('\n[Test 13] Verifying Multilingual Chatbot (EN, UR, Hinglish, Off-topic, Allergy)...');
  const { detectLanguage } = await import('./server/services/chatService.js');
  assert(detectLanguage('Suggest a quick chicken dinner') === 'en', 'English detection failed');
  assert(detectLanguage('مجھے کوئی آسان سبزی کی ترکیب بتائیں') === 'ur', 'Urdu detection failed');
  assert(detectLanguage('Mujhe Eid ke liye koi acha outfit batao') === 'hinglish', 'Hinglish detection failed');

  let capturedSystemPrompt = '';
  let capturedUserPrompt = '';
  const chatApp = createApp({
    getDb: () => upgradeDb,
    generateChatReply: async ({ system, user, language, cleanMessage }) => {
      capturedSystemPrompt = system;
      capturedUserPrompt = user;
      if (/python|code|sorting/i.test(cleanMessage)) {
        return 'I can only help with Pakistani recipes, fashion, and travel.';
      }
      if (language === 'ur') {
        return 'آپ آلو گوبھی آزما سکتے ہیں۔ براہ کرم کھانے سے پہلے الرجی کے اجزاء ضرور چیک کریں۔';
      }
      if (language === 'hinglish') {
        return 'Eid ke liye aap Emerald Green Kurta try kar sakte hain!';
      }
      if (/allergy|nut/i.test(cleanMessage)) {
        return 'You can try Fruit Chaat from our dataset. Always double-check ingredients for nut allergies.';
      }
      return 'You can try Chicken Karahi from our dataset. Please check ingredients for allergies.';
    },
  });

  // 1. English recipe message
  const enChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'Suggest a quick chicken dinner recipe' },
  });
  assert(enChat.status === 200 && enChat.body.language === 'en', 'EN chat failed');
  assert(enChat.body.matchedRecipesCount > 0, 'EN recipe query should retrieve dataset matches');
  assert(capturedSystemPrompt.includes('MATCHED_RECIPES_DATASET'), 'System prompt must include dataset recipes');

  // 2. Urdu message
  const urChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'مجھے کوئی آسان سبزی کی ترکیب بتائیں' },
  });
  assert(urChat.status === 200 && urChat.body.language === 'ur', 'UR chat failed');
  assert(/[\u0600-\u06FF]/.test(urChat.body.reply), 'UR reply must be in Urdu script');
  assert(capturedSystemPrompt.includes('Urdu (Arabic script)'), 'System prompt must enforce Urdu');

  // 3. Hinglish message
  const hinglishChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'Mujhe Eid ke liye koi acha outfit batao' },
  });
  assert(hinglishChat.status === 200 && hinglishChat.body.language === 'hinglish', 'Hinglish chat failed');
  assert(capturedSystemPrompt.includes('Hinglish / Roman Urdu'), 'System prompt must enforce Hinglish');

  // 4. Off-topic question
  const offTopicChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'Write a Python sorting algorithm' },
  });
  assert(offTopicChat.status === 200 && /only help with/i.test(offTopicChat.body.reply), 'Off-topic refusal failed');
  assert(capturedSystemPrompt.includes('SCOPE RULE'), 'System prompt must include SCOPE RULE');

  // 5. Allergy question
  const allergyChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'I have a nut allergy, what sweet dish can I eat?' },
  });
  assert(allergyChat.status === 200 && /allerg/i.test(allergyChat.body.reply), 'Allergy chat failed');
  assert(capturedSystemPrompt.includes('ALLERGY RULE'), 'System prompt must include ALLERGY RULE');
  assert(capturedUserPrompt.includes('RECENT CONVERSATION'), 'Chat must include recent messages context');

  // Verify DB persistence (5 user + 5 assistant = 10 messages)
  const histChat = await invokeApp(chatApp, {
    url: '/api/chat',
    method: 'GET',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
  assert(histChat.status === 200 && histChat.body.messages.length === 10, `Expected 10 persisted messages, got ${histChat.body.messages?.length}`);

  // Verify input length validation (>1000 chars rejected)
  const longChat = await invokeApp(chatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'a'.repeat(1005) },
  });
  assert(longChat.status === 400, 'Expected 400 for >1000 char chat message');

  // Verify fallback in Urdu when LLM throws
  const failChatApp = createApp({
    getDb: () => upgradeDb,
    generateChatReply: async () => {
      throw new Error('503 Service Unavailable');
    },
  });
  const failUrChat = await invokeApp(failChatApp, {
    url: '/api/chat',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { message: 'مجھے بریانی کی ترکیب چاہیے' },
  });
  assert(failUrChat.status === 200 && failUrChat.body.fallback === true && /[\u0600-\u06FF]/.test(failUrChat.body.reply), 'Urdu fallback failed');

  // Verify clear chat
  const clearRes = await invokeApp(chatApp, {
    url: '/api/chat',
    method: 'DELETE',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
  assert(clearRes.status === 200 && clearRes.body.ok === true, 'Clear chat failed');

  console.log('✓ Phase 13 Multilingual Chatbot passed.');

  // =========================================================
  // TEST 14: Meal Planner, Smart Shopping Merge, Occasion Mode & Usage Limits
  // =========================================================
  console.log('\n[Test 14] Verifying Meal Planner, Shopping Merge, Occasion Mode & Usage Limits...');
  const { generateWeeklyMealPlan, mergeMealPlanIngredients } = await import('./server/services/mealPlannerService.js');

  // 1. Meal plan generation: no repeats, combined allergy safety
  const planRes = generateWeeklyMealPlan({
    recipes: seededRecipes,
    preferences: { diet: 'Any Diet', spiceLevel: 'Medium', allergies: 'Nut-Free' },
    familyProfiles: [{ name: 'Zain', diet: 'Any Diet', allergies: ['Dairy'] }],
    occasionMode: 'normal',
    familySize: 4,
  });
  const planIds = planRes.items.map((i) => i.recipeId);
  assert(planIds.length === 21, `Expected 21 slots for normal week, got ${planIds.length}`);
  assert(new Set(planIds).size === planIds.length, 'Meal plan must not repeat recipes within the week');
  for (const item of planRes.items) {
    const rec = seededRecipes.find((r) => String(r.id) === String(item.recipeId));
    assert(rec, 'Plan item must exist in dataset');
    assert(!rec.allergens.includes('nuts') && !rec.allergens.includes('dairy'), `Allergy safety violated for ${rec.recipe_name}`);
  }

  // Ramadan mode slots
  const ramadanPlan = generateWeeklyMealPlan({
    recipes: seededRecipes,
    preferences: { diet: 'Any Diet' },
    occasionMode: 'ramadan',
    familySize: 4,
  });
  assert(ramadanPlan.items.length === 14, `Expected 14 slots (7x2) in Ramadan mode, got ${ramadanPlan.items.length}`);
  assert(ramadanPlan.items.every((i) => i.slot === 'sehri' || i.slot === 'iftar'), 'Ramadan mode must use sehri/iftar slots');

  // 2. Shopping list merging (adds up duplicate quantities & groups categories)
  const mockRecipesById = new Map([
    [
      'r1',
      {
        id: 'r1',
        servings: 4,
        ingredients: [
          { name: 'Chicken', quantity: '500 g' },
          { name: 'Onion', quantity: '2 medium' },
          { name: 'Turmeric', quantity: '1 tsp' },
        ],
      },
    ],
    [
      'r2',
      {
        id: 'r2',
        servings: 4,
        ingredients: [
          { name: 'Chicken', quantity: '500 g' },
          { name: 'Yogurt', quantity: '1 cup' },
          { name: 'Turmeric', quantity: '1 tsp' },
        ],
      },
    ],
  ]);
  const merged = mergeMealPlanIngredients(
    [
      { recipeId: 'r1', servings: 4 },
      { recipeId: 'r2', servings: 4 },
    ],
    mockRecipesById
  );
  const chickenItem = merged.items.find((i) => i.name.toLowerCase() === 'chicken');
  assert(chickenItem && chickenItem.quantity === '1 kg' && chickenItem.category === 'meat', `Expected merged Chicken = 1 kg (meat), got ${JSON.stringify(chickenItem)}`);
  const turmericItem = merged.items.find((i) => i.name.toLowerCase() === 'turmeric');
  assert(turmericItem && turmericItem.quantity === '10 ml' && turmericItem.category === 'spices', `Expected merged Turmeric = 10 ml (spices), got ${JSON.stringify(turmericItem)}`);
  assert(merged.costLabel === 'estimate unavailable', `Expected 'estimate unavailable' when prices are null, got ${merged.costLabel}`);

  // 3. Usage limits + Billing (Free vs Premium) via HTTP routes (with PREMIUM_ENABLED=true)
  const prevPremiumFlag = process.env.PREMIUM_ENABLED;
  process.env.PREMIUM_ENABLED = 'true';
  try {
    const billingApp = createApp({ getDb: () => upgradeDb });
  const planGen1 = await invokeApp(billingApp, {
    url: '/api/planner/generate',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { occasionMode: 'normal', familySize: 4 },
  });
  assert(planGen1.status === 201 && planGen1.body.plan?.items?.length === 21, '1st weekly plan should succeed');

  // 2nd plan on Free tier must return 402
  const planGen2 = await invokeApp(billingApp, {
    url: '/api/planner/generate',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { occasionMode: 'eid', familySize: 4 },
  });
  assert(planGen2.status === 402 && planGen2.body.upgradeRequired === true, `Expected 402 on 2nd weekly plan for Free tier, got ${planGen2.status}`);

  // Export on Free tier must return 403
  const exportFree = await invokeApp(billingApp, {
    url: `/api/planner/${planGen1.body.plan.id}/export`,
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
  assert(exportFree.status === 403 && exportFree.body.upgradeRequired === true, 'Export must require Premium');

  // JazzCash placeholder returns 202 pending_adapter
  const jcRes = await invokeApp(billingApp, {
    url: '/api/billing/checkout',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { planId: 'premium', provider: 'jazzcash' },
  });
  assert(jcRes.status === 202 && jcRes.body.status === 'pending_adapter', 'JazzCash placeholder failed');

  // Mock checkout activates Premium
  const mockCheckout = await invokeApp(billingApp, {
    url: '/api/billing/checkout',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { planId: 'premium', provider: 'mock' },
  });
  assert(mockCheckout.status === 200 && mockCheckout.body.plan?.id === 'premium', 'Mock checkout failed to activate Premium');

  // Now 2nd weekly plan & WhatsApp export succeed on Premium!
  const planGenPremium = await invokeApp(billingApp, {
    url: '/api/planner/generate',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { occasionMode: 'eid', familySize: 4, keepLocked: false },
  });
  assert(planGenPremium.status === 201, 'Premium weekly plan should succeed');

  const exportPremium = await invokeApp(billingApp, {
    url: `/api/planner/${planGenPremium.body.plan.id}/export`,
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
    assert(exportPremium.status === 200 && exportPremium.body.whatsappUrl.startsWith('https://wa.me/'), 'Premium WhatsApp export failed');
  } finally {
    if (prevPremiumFlag === undefined) {
      delete process.env.PREMIUM_ENABLED;
    } else {
      process.env.PREMIUM_ENABLED = prevPremiumFlag;
    }
  }

  console.log('✓ Phase 14 Meal Planner, Shopping Merge, Occasion Mode & Usage Limits passed.');

  // =========================================================
  // TEST 15: B2B Multi-Tenant API (/api/v1), BYO Catalog Isolation, Widget Origin, Quota & Admin
  // =========================================================
  console.log('\n[Test 15] Verifying B2B Multi-Tenant API, Key Hashing, Tenant Isolation, Quota & Widget Origin...');
  const { hashApiKey } = await import('./server/models/orgModel.js');
  const b2bApp = createApp({
    getDb: () => upgradeDb,
    embedText: async (txt) => (txt.toLowerCase().includes('burger') ? [1, 0, 0] : [0, 1, 0]),
    generateText: async ({ user }) => {
      if (user.includes('Org A Secret Burger')) {
        return JSON.stringify({
          recommendations: [{ title: 'Org A Secret Burger', description: 'Tenant A', pricePkr: 900, tags: ['burger'], whyRecommended: 'From Org A catalog' }],
        });
      }
      return JSON.stringify({
        recommendations: [{ title: 'Org B Silk Kurta', description: 'Tenant B', pricePkr: 4500, tags: ['kurta'], whyRecommended: 'From Org B catalog' }],
      });
    },
  });

  // Create Tenant A & Tenant B
  const orgARes = await invokeApp(b2bApp, {
    url: '/api/b2b/orgs',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { name: 'Tenant A Kitchen', industry: 'recipes', planId: 'starter' },
  });
  assert(orgARes.status === 201 && orgARes.body.org?.widgetKey, 'Org A creation failed');
  const orgAId = orgARes.body.org.id;

  // Create second user for Tenant B
  const regB = await invokeApp(b2bApp, {
    url: '/api/auth/register',
    body: { name: 'Owner B', email: 'ownerb@example.com', password: 'Password123', confirmPassword: 'Password123' },
  });
  const tokenB = regB.body.token;
  const orgBRes = await invokeApp(b2bApp, {
    url: '/api/b2b/orgs',
    headers: { authorization: `Bearer ${tokenB}` },
    body: { name: 'Tenant B Boutique', industry: 'fashion', planId: 'business' },
  });
  const orgBId = orgBRes.body.org.id;

  // Disable public fallback on Org A & set allowedDomains for Origin test
  await invokeApp(b2bApp, {
    url: `/api/b2b/orgs/${orgAId}/settings`,
    method: 'PUT',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { fallbackToPublic: false, allowedDomains: ['shop.pk'] },
  });

  // Create API Key for Org A & verify hashing
  const keyARes = await invokeApp(b2bApp, {
    url: `/api/b2b/orgs/${orgAId}/keys`,
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { name: 'Prod Key A' },
  });
  assert(keyARes.status === 201 && keyARes.body.plainKey.startsWith('pk_live_'), 'API key creation failed');
  const plainKeyA = keyARes.body.plainKey;
  const storedKeyRow = upgradeDb.prepare('SELECT key_hash, key_prefix FROM api_keys WHERE id = ?').get(keyARes.body.keyRecord.id);
  assert(storedKeyRow.key_hash === hashApiKey(plainKeyA), 'API key must be stored as SHA-256 hash');

  // Upload BYO catalog to Org A and Org B
  const impA = await invokeApp(b2bApp, {
    url: `/api/b2b/orgs/${orgAId}/catalog/import`,
    headers: { authorization: `Bearer ${loginRes.body.token}` },
    body: { format: 'json', raw: [{ title: 'Org A Secret Burger', category: 'recipes', description: 'Spicy zinger', pricePkr: 900, tags: ['burger'] }] },
  });
  assert(impA.status === 201 && impA.body.importedCount === 1, 'Org A catalog import failed');

  const impB = await invokeApp(b2bApp, {
    url: `/api/b2b/orgs/${orgBId}/catalog/import`,
    headers: { authorization: `Bearer ${tokenB}` },
    body: { format: 'json', raw: [{ title: 'Org B Silk Kurta', category: 'fashion', description: 'Festive kurta', pricePkr: 4500, tags: ['kurta'] }] },
  });
  assert(impB.status === 201 && impB.body.importedCount === 1, 'Org B catalog import failed');

  // Tenant isolation test: Org A key querying fashion returns [] (never Org B's kurta!)
  const isoTest = await invokeApp(b2bApp, {
    url: '/api/v1/recommend',
    headers: { 'x-api-key': plainKeyA, origin: 'https://shop.pk' },
    body: { category: 'fashion', freeText: 'kurta', language: 'en' },
  });
  assert(isoTest.status === 200 && isoTest.body.recommendations.length === 0, 'Tenant isolation breached: Org A saw non-Org A items');

  // Org A key querying recipes returns Org A Secret Burger
  const v1Ok = await invokeApp(b2bApp, {
    url: '/api/v1/recommend',
    headers: { 'x-api-key': plainKeyA, origin: 'https://shop.pk' },
    body: { category: 'recipes', freeText: 'burger', language: 'en' },
  });
  assert(v1Ok.status === 200 && v1Ok.body.source === 'org_catalog' && v1Ok.body.recommendations[0]?.title === 'Org A Secret Burger', 'v1 catalog recommend failed');

  // Widget Origin check: evil.com blocked with 403, shop.pk allowed with 200
  const badOrigin = await invokeApp(b2bApp, {
    url: `/api/widget/config?key=${orgARes.body.org.widgetKey}`,
    method: 'GET',
    headers: { origin: 'https://evil.com' },
  });
  assert(badOrigin.status === 403, `Expected 403 for disallowed origin, got ${badOrigin.status}`);

  const goodOrigin = await invokeApp(b2bApp, {
    url: `/api/widget/config?key=${orgARes.body.org.widgetKey}`,
    method: 'GET',
    headers: { origin: 'https://shop.pk' },
  });
  assert(goodOrigin.status === 200 && goodOrigin.body.config?.category === 'recipes', 'Allowed origin widget config failed');

  // Monthly quota enforcement test: simulate 5000 usage rows for Org A (Starter quota = 5000)
  upgradeDb.prepare(`UPDATE organizations SET plan_id = 'starter' WHERE id = ?`).run(orgAId);
  const monthKey = new Date().toISOString().slice(0, 7);
  const insUsage = upgradeDb.prepare("INSERT INTO api_usage (org_id, endpoint, status_code, period_month) VALUES (?, '/api/v1/recommend', 200, ?)");
  upgradeDb.exec('BEGIN');
  for (let i = 0; i < 5000; i += 1) insUsage.run(orgAId, monthKey);
  upgradeDb.exec('COMMIT');

  const quotaHit = await invokeApp(b2bApp, {
    url: '/api/v1/recommend',
    headers: { 'x-api-key': plainKeyA, origin: 'https://shop.pk' },
    body: { category: 'recipes', freeText: 'burger' },
  });
  assert(quotaHit.status === 429 && quotaHit.headers['retry-after'] === '3600', `Expected 429 with Retry-After on quota exhaustion, got ${quotaHit.status}`);

  // OpenAPI & Widget.js
  const openapiRes = await invokeApp(b2bApp, { url: '/api/openapi.json', method: 'GET' });
  assert(openapiRes.status === 200 && openapiRes.body.paths['/recommend'], 'OpenAPI spec missing');
  const widgetJsRes = await invokeApp(b2bApp, { url: '/widget.js', method: 'GET' });
  assert(widgetJsRes.status === 200, 'widget.js endpoint failed');

  // Super-admin check: normal user B gets 403, super_admin gets 200
  const nonAdmin = await invokeApp(b2bApp, {
    url: '/api/admin/orgs',
    method: 'GET',
    headers: { authorization: `Bearer ${tokenB}` },
  });
  assert(nonAdmin.status === 403, 'Non-admin must get 403');

  upgradeDb.prepare("UPDATE users SET role = 'super_admin' WHERE email = 'aima@example.com'").run();
  const adminOrgs = await invokeApp(b2bApp, {
    url: '/api/admin/orgs',
    method: 'GET',
    headers: { authorization: `Bearer ${loginRes.body.token}` },
  });
  assert(adminOrgs.status === 200 && adminOrgs.body.orgs.length >= 2, 'Super-admin orgs list failed');

  console.log('✓ Phase 15 B2B Multi-Tenant API, Key Hashing, Tenant Isolation, Quota & Widget Origin passed.');

  // =========================================================
  // TEST 16: Travel Destinations Dataset, RAG Grounding & Verified Photo Attachment
  // =========================================================
  console.log('\n[Test 16] Verifying Travel Dataset, RAG Grounding & Verified Photo Attachment...');
  const { validateTravelDataset } = await import('./scripts/validate-travel.js');
  const {
    loadTravelDestinations,
    retrieveTravelDestinations,
    attachVerifiedTravelPhotos,
  } = await import('./server/rag/travel.js');

  const valTravel = validateTravelDataset({ checkFilesOnDisk: false });
  assert(valTravel.count >= 50, `Expected >= 50 travel destinations, got ${valTravel.count}`);

  const allDestinations = loadTravelDestinations();
  const mtRet = retrieveTravelDestinations({ preferences: { destinationType: 'Northern Areas & Mountains' } }, allDestinations);
  assert(!mtRet.retrievalFallback && mtRet.hits.length > 0 && mtRet.hits[0].category === 'mountains', 'Mountain retrieval failed');

  const intlRet = retrieveTravelDestinations({ preferences: { tripScope: 'International' }, freeText: 'Paris' }, allDestinations);
  assert(intlRet.retrievalFallback === true && intlRet.reason === 'destination_out_of_dataset', 'International trip should trigger out-of-dataset fallback');

  // Verify model-invented image URLs are stripped and unknown destinationIds are dropped
  const groundedOutput = attachVerifiedTravelPhotos(
    [
      {
        destinationId: 'hunza-valley',
        title: 'Hunza Escape',
        destination: 'Hunza Valley',
        imageUrl: 'https://evil-fake-ai-url.com/fake.jpg',
        highlights: ['Baltit Fort'],
        days: [{ day: '1', plan: 'Arrive' }],
        estimatedCostRs: 45000,
        bestSeason: 'May',
        whyRecommended: 'Great mountain getaway.',
      },
      {
        destinationId: 'unknown-fake-id-999',
        title: 'Atlantis',
        destination: 'Atlantis',
        imageUrl: 'https://evil-fake-ai-url.com/atlantis.jpg',
      },
    ],
    allDestinations,
    { allowGenericFallback: false }
  );
  assert(groundedOutput.length === 1, 'Unknown destinationId must be dropped in grounded mode');
  assert(groundedOutput[0].destinationId === 'hunza-valley', 'Expected hunza-valley');
  assert(!String(groundedOutput[0].imageUrl || '').includes('evil-fake-ai-url.com'), 'Model-invented imageUrl must NEVER survive');

  // Generic fallback must be labeled "no verified photo"
  const genericOut = attachVerifiedTravelPhotos(
    [{ title: 'Paris Getaway', destination: 'Paris', imageUrl: 'https://fake.com/paris.jpg' }],
    allDestinations,
    { allowGenericFallback: true }
  );
  assert(genericOut[0].verifiedPhoto === false && genericOut[0].photoLabel === 'no verified photo' && genericOut[0].imageUrl === null, 'Generic fallback must have null imageUrl and "no verified photo" label');

  console.log('✓ Phase 16 Travel Dataset, RAG Grounding & Verified Photo Attachment passed.');

  console.log('\n[Test 17] Verifying Recipe & Fashion Images, Grounding & Security...');
  const { attachVerifiedRecipeImages, loadRecipeImages } = await import('./server/rag/recipeImages.js');
  const { attachVerifiedFashionPhotos, loadFashionCatalog, retrieveFashionCandidates } = await import('./server/rag/fashion.js');

  const recipeImagesMap = loadRecipeImages(true);
  assert(Object.keys(recipeImagesMap).length >= 115, 'recipe_images.json must cover all recipes');
  for (const [id, meta] of Object.entries(recipeImagesMap)) {
    if (meta.imageStatus === 'approved') {
      assert(meta.imageFile && fs.existsSync(path.join(process.cwd(), 'public', meta.imageFile.replace(/^\/+/, ''))), `Approved recipe ${id} missing file`);
    }
  }

  const fashionCatalog = loadFashionCatalog(true);
  assert(fashionCatalog.length >= 35, 'fashion_catalog.json must have ~40 items');
  const fIds = new Set(fashionCatalog.map((i) => i.id));
  assert(fIds.size === fashionCatalog.length, 'fashion_catalog.json must have no duplicate IDs');
  for (const item of fashionCatalog) {
    if (item.imageStatus === 'approved') {
      assert(Array.isArray(item.images) && item.images.length > 0, `Approved fashion item ${item.id} must have images`);
      for (const img of item.images) {
        assert(fs.existsSync(path.join(process.cwd(), 'public', img.imageFile.replace(/^\/+/, ''))), `Approved fashion ${item.id} missing file`);
      }
    }
  }

  const recipeOut = attachVerifiedRecipeImages([
    { title: 'Biryani', sourceRecipeId: 'chicken-biryani-001', imageUrl: 'https://evil.example.com/ai.jpg' },
    { title: 'Unknown', sourceRecipeId: 'nonexistent-recipe-999', imageUrl: 'https://evil.example.com/x.jpg' },
  ]);
  assert(!String(recipeOut[0].imageUrl || '').includes('evil.example.com'), 'Model-invented recipe imageUrl must be stripped');
  assert(!String(recipeOut[1].imageUrl || '').includes('evil.example.com'), 'Unknown recipe imageUrl must be stripped');

  const fashionHits = retrieveFashionCandidates({ occasion: 'eid', season: 'summer', gender: 'women' }, 'lawn', 5);
  assert(fashionHits.length > 0, 'retrieveFashionCandidates must return matches');

  const fashionOut = attachVerifiedFashionPhotos([
    {
      title: 'Eid Lawn Look',
      catalogItemIds: ['embroidered-lawn-3piece-01', 'fake-unknown-catalog-id'],
      imageUrl: 'https://evil.example.com/fashion.jpg',
    },
  ]);
  assert(fashionOut[0].catalogItemIds.length === 1 && fashionOut[0].catalogItemIds[0] === 'embroidered-lawn-3piece-01', 'Unknown catalogItemId must be dropped');
  assert(!String(fashionOut[0].imageUrl || '').includes('evil.example.com'), 'Model-invented fashion imageUrl must be stripped');

  console.log('✓ Phase 17 Recipe & Fashion Images, Grounding & Security passed.');

  console.log('\n[Test 18] Verifying Fashion Gender Support (DB Migration, RAG Filter, Schema & Chat)...');
  const { fashionItemSchema } = await import('./server/schemas.js');
  const { formatPreferencesRow } = await import('./server/models/preferencesModel.js');
  const { detectFashionGenderFromQuery } = await import('./server/services/chatService.js');

  // 1. Schema validation
  const validMaleItem = fashionItemSchema.safeParse({
    title: 'Ivory Sherwani',
    gender: 'male',
    pieces: [{ item: 'Sherwani', notes: 'Raw silk' }],
    colorPalette: ['Ivory', 'Gold'],
    estimatedCostRs: 45000,
    whereToShop: ['J.'],
    whyRecommended: 'Classic Pakistani groom sherwani tailored for winter baraat ceremonies.',
  });
  assert(validMaleItem.success, 'fashionItemSchema should accept gender="male"');
  const invalidGenderItem = fashionItemSchema.safeParse({
    title: 'Invalid',
    gender: 'alien',
    pieces: [{ item: 'X', notes: 'Y' }],
    colorPalette: ['Red'],
    estimatedCostRs: 1000,
    whereToShop: ['Shop'],
    whyRecommended: 'Long enough reason string exceeding forty characters easily.',
  });
  assert(!invalidGenderItem.success, 'fashionItemSchema must reject invalid gender values');

  // 2. Old preferences row without fashion_gender defaults cleanly to 'both'
  const legacyFormatted = formatPreferencesRow({
    food_diet: 'Halal',
    food_spice: 'Medium',
    food_allergies: 'None',
    food_cooking_time: '30 min',
    fashion_style: 'Casual',
    fashion_colors: 'Neutral',
    fashion_size: 'M',
    fashion_budget: 'Mid-range',
    travel_budget: 'Mid-range',
    travel_days: '5 days',
    travel_interests: '["mountains"]',
  });
  assert(legacyFormatted.fashion.fashionGender === 'both', 'Legacy preferences without fashion_gender must default to "both"');

  // 3. Male requests return zero female outfits & vice versa; Both returns a mix
  const maleCandidates = retrieveFashionCandidates({ fashionGender: 'male', occasion: 'eid' }, '', 10);
  assert(maleCandidates.length > 0 && maleCandidates.every((c) => c.gender !== 'women'), 'Male candidates must never contain women items');

  const femaleCandidates = retrieveFashionCandidates({ fashionGender: 'female', occasion: 'eid' }, '', 10);
  assert(femaleCandidates.length > 0 && femaleCandidates.every((c) => c.gender !== 'men'), 'Female candidates must never contain men items');

  const bothCandidates = retrieveFashionCandidates({ fashionGender: 'both', occasion: 'eid' }, '', 10);
  assert(
    bothCandidates.some((c) => c.gender === 'women') && bothCandidates.some((c) => c.gender === 'men'),
    'Both candidates must include a mix of women and men items'
  );

  // Server-side gender enforcement drops mismatched outfits
  const maleEnforced = attachVerifiedFashionPhotos(
    [
      { title: 'Lehenga', gender: 'female', catalogItemIds: ['bridal-zardozi-lehenga-04'] },
      { title: 'Sherwani', gender: 'male', catalogItemIds: ['royal-groom-sherwani-09'] },
    ],
    'male'
  );
  assert(maleEnforced.length === 1 && maleEnforced[0].gender === 'male', 'Male request must drop female outfits');

  const femaleEnforced = attachVerifiedFashionPhotos(
    [
      { title: 'Sherwani', gender: 'male', catalogItemIds: ['royal-groom-sherwani-09'] },
      { title: 'Lawn Suit', gender: 'female', catalogItemIds: ['embroidered-lawn-3piece-01'] },
    ],
    'female'
  );
  assert(femaleEnforced.length === 1 && femaleEnforced[0].gender === 'female', 'Female request must drop male outfits');

  // 4. Chatbot multilingual gender detection
  assert(detectFashionGenderFromQuery('mere liye Eid ka kurta pajama aur waistcoat suggest karo', 'both') === 'male', 'Hinglish male query failed');
  assert(detectFashionGenderFromQuery('meri behan ke liye lehenga suggest karo', 'both') === 'female', 'Hinglish female query failed');
  assert(detectFashionGenderFromQuery('شادی کے لیے شیروانی دکھائیں', 'both') === 'male', 'Urdu male query failed');
  assert(detectFashionGenderFromQuery('Eid outfit ideas please', 'female') === 'female', 'Neutral query should fall back to saved fashionGender');

  console.log('✓ Phase 18 Fashion Gender Support passed.');

  console.log('\n[Test 19] Verifying Growth Features (Step Timers, Translation Cache, Share Tokens, Referrals)...');
  const { parseStepDurationMinutes } = await import('./src/utils/stepDuration.js');
  const {
    ensureReferralCode,
    registerReferral,
    tryQualifyAndRewardReferral,
    getReferralStats,
  } = await import('./server/services/referralService.js');
  const {
    createShareToken,
    getActiveSharedItem,
    renderPublicShareHtml,
  } = await import('./server/routes/shareRoutes.js');

  // 1. Duration parsing for steps
  assert(parseStepDurationMinutes('Simmer for 10 minutes on low heat.') === 10, '10 minutes failed');
  assert(parseStepDurationMinutes('Bake for 1 hour 15 minutes until golden.') === 75, '1 hour 15 minutes failed');
  assert(parseStepDurationMinutes('Marinate for 2.5 hours in the fridge.') === 150, '2.5 hours failed');
  assert(parseStepDurationMinutes('Garnish with fresh coriander and serve.') === null, 'Step without duration must return null');

  // 2. Referral rules (self-referral blocked, idempotent reward, cap)
  const osMod = await import('node:os');
  const pathMod = await import('node:path');
  const { getDb } = await import('./server/config/db.js');
  const { createUser } = await import('./server/models/userModel.js');
  const { addHistoryEntry } = await import('./server/models/historyModel.js');
  const refDb = getDb(pathMod.default.join(osMod.default.tmpdir(), `pasand-growth-${Date.now()}.db`));
  const ts = Date.now();
  const u1 = createUser(refDb, { name: 'Referrer', email: `ref1-${ts}@example.com`, passwordHash: 'hash1' });
  const u2 = createUser(refDb, { name: 'Friend', email: `friend1-${ts}@example.com`, passwordHash: 'hash2' });
  const refCode = ensureReferralCode(refDb, u1.id);
  assert(refCode && refCode.length >= 6, 'Referral code should be generated');

  const selfAttempt = registerReferral(refDb, { referredUserId: u1.id, code: refCode, signupIp: '10.0.0.1' });
  assert(!selfAttempt.ok && selfAttempt.reason === 'self_referral_blocked', 'Self-referral must be blocked');

  const validRef = registerReferral(refDb, { referredUserId: u2.id, code: refCode, signupIp: '10.0.0.2' });
  assert(validRef.ok, 'Valid referral should succeed');

  const uDupIp = createUser(refDb, { name: 'DupIp', email: `dup-${ts}@example.com`, passwordHash: 'hash3' });
  const dupAttempt = registerReferral(refDb, { referredUserId: uDupIp.id, code: refCode, signupIp: '10.0.0.2' });
  assert(!dupAttempt.ok && dupAttempt.reason === 'duplicate_ip_blocked', 'Same-IP abuse must be blocked');

  // Before onboarding + recommendation: should not reward
  const preQual = tryQualifyAndRewardReferral(refDb, u2.id);
  assert(!preQual.rewarded, 'Should not reward before onboarding & recommendation');

  // Complete onboarding + add 1 history entry
  refDb.prepare('UPDATE users SET onboarding_completed = 1 WHERE id = ?').run(u2.id);
  addHistoryEntry(refDb, {
    userId: u2.id,
    category: 'recipes',
    preferences: {},
    freeText: 'biryani',
    recommendations: [{ title: 'Chicken Biryani' }],
  });

  const reward1 = tryQualifyAndRewardReferral(refDb, u2.id);
  assert(reward1.rewarded === true && reward1.days === 7, 'First qualification should grant 7 days');

  // Idempotent: calling again must NOT reward twice
  const reward2 = tryQualifyAndRewardReferral(refDb, u2.id);
  assert(reward2.rewarded === false && reward2.reason === 'already_rewarded', 'Reward grant must be idempotent');

  const refStats = getReferralStats(refDb, u1.id);
  assert(refStats.rewardedCount === 1 && refStats.totalDaysEarned === 7, 'Referrer stats must reflect 1 reward (7 days)');

  // 3. Share token generation/revocation and public HTML PII/XSS safety
  const sToken = createShareToken();
  assert(sToken.length === 32, 'Share token should be 32 hex chars');
  refDb.prepare(
    'INSERT INTO shared_items (token, user_id, category, title, item_json) VALUES (?, ?, ?, ?, ?)'
  ).run(
    sToken,
    u1.id,
    'recipes',
    'Test <script>alert(1)</script> Biryani',
    JSON.stringify({ email: 'secret@example.com', allergies: 'Peanuts', timeMinutes: 45, whyRecommended: 'Tasty dish' })
  );
  const activeShare = getActiveSharedItem(refDb, sToken);
  assert(activeShare && !activeShare.item.email && !activeShare.item.allergies, 'Shared item must strip email & allergies');
  const shareHtml = renderPublicShareHtml(activeShare, 'http://localhost:3001');
  assert(!shareHtml.includes('secret@example.com') && !shareHtml.includes('<script>alert(1)</script>'), 'Public share HTML must escape XSS and leak zero PII');

  // Revoke share token
  refDb.prepare("UPDATE shared_items SET revoked_at = datetime('now') WHERE token = ?").run(sToken);
  assert(getActiveSharedItem(refDb, sToken) === null, 'Revoked share token must not resolve');

  // 4. Translation caching (calls LLM once, second time from DB cache)
  let translateCalls = 0;
  const growthApp = createApp({
    getDb: () => refDb,
    generateText: async () => {
      translateCalls += 1;
      return JSON.stringify({ steps: ['پہلا مرحلہ', 'دوسرا مرحلہ'] });
    },
  });
  const growthSrv = growthApp.listen(0);
  const growthPort = growthSrv.address().port;
  try {
    const tCookieRes = await fetch(`http://127.0.0.1:${growthPort}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TransUser',
        email: `trans-${ts}@example.com`,
        password: 'Password123!',
        confirmPassword: 'Password123!',
      }),
    });
    const rawCookies = typeof tCookieRes.headers.getSetCookie === 'function'
      ? tCookieRes.headers.getSetCookie()
      : [tCookieRes.headers.get('set-cookie') || ''];
    const authCookie = rawCookies.map((c) => c.split(';')[0]).join('; ');
    const csrfMatch = authCookie.match(/recs_csrf=([^;]+)/);
    const csrfTok = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';

    const t1 = await fetch(`http://127.0.0.1:${growthPort}/api/recipes/chicken-biryani-test-${ts}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authCookie, 'X-CSRF-Token': csrfTok },
      body: JSON.stringify({ language: 'ur', steps: ['Step 1', 'Step 2'] }),
    }).then((r) => r.json());
    assert(t1.aiTranslated === true && t1.cached === false && translateCalls === 1, 'First translate should call LLM');

    const t2 = await fetch(`http://127.0.0.1:${growthPort}/api/recipes/chicken-biryani-test-${ts}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authCookie, 'X-CSRF-Token': csrfTok },
      body: JSON.stringify({ language: 'ur', steps: ['Step 1', 'Step 2'] }),
    }).then((r) => r.json());
    assert(t2.aiTranslated === true && t2.cached === true && translateCalls === 1, 'Second translate must hit DB cache');
  } finally {
    growthSrv.close();
  }

  console.log('✓ Phase 19 Growth Features passed.');

  console.log('\n[Test 20] Verifying Grocery Store Links, Pack-Size Rounding, Kiryana WhatsApp & Opt-Out...');
  const { validateStoresConfig } = await import('./scripts/validate-stores.js');
  const {
    buildStoreSearchUrl,
    convertToBuyingUnit,
    isValidWhatsappPhone,
    recordOutboundClick,
    updateUserGrocerySettings,
  } = await import('./server/services/groceryService.js');
  const { formatKiryanaMessage } = await import('./src/utils/groceryHelpers.js');

  // 1. Store validation
  const storeCheck = validateStoresConfig();
  assert(storeCheck.ok && storeCheck.count >= 8, `Expected >= 8 valid stores, got: ${JSON.stringify(storeCheck)}`);

  // 2. URL building & encoding (spaces and Urdu) + affiliate flag
  const sampleStore = {
    id: 'test-store',
    enabled: true,
    searchUrlTemplate: 'https://example.pk/search?q={query}',
    affiliateUrlTemplate: '',
  };
  const spaceUrl = buildStoreSearchUrl(sampleStore, 'Basmati Rice');
  assert(spaceUrl.url === 'https://example.pk/search?q=Basmati%20Rice' && !spaceUrl.isAffiliate, 'Space URL encoding failed');
  const urduUrl = buildStoreSearchUrl(sampleStore, 'باسمتی چاول');
  assert(urduUrl.url.includes(encodeURIComponent('باسمتی چاول')), 'Urdu URL encoding failed');

  const affStore = { ...sampleStore, affiliateUrlTemplate: 'https://aff.example.pk/?q={query}' };
  const affUrl = buildStoreSearchUrl(affStore, 'Milk');
  assert(affUrl.isAffiliate && affUrl.url === 'https://aff.example.pk/?q=Milk', 'Affiliate template should be used when set');

  // 3. Pack-size rounding
  assert(convertToBuyingUnit('Eggs', '6 pieces') === '1 dozen', '6 eggs should round up to 1 dozen');
  assert(convertToBuyingUnit('Chicken', '600 g') === '1 kg', '600g chicken should round up to 1 kg');
  assert(convertToBuyingUnit('Cooking Oil', '2 cups') === '1 liter', '2 cups oil should round up to 1 liter');
  assert(convertToBuyingUnit('Exotic Saffron', '2 pinches') === '2 pinches', 'Unknown item must keep original quantity');

  // 4. WhatsApp number validation & 3-language Kiryana messages
  assert(isValidWhatsappPhone('03001234567') && isValidWhatsappPhone('+923001234567') && isValidWhatsappPhone('+14155552671'), 'Valid WhatsApp numbers rejected');
  assert(!isValidWhatsappPhone('12345'), 'Invalid short phone must be rejected');

  const sampleItems = [{ itemName: 'Basmati Rice', buyingUnit: '2 kg', checked: false }];
  const msgEn = formatKiryanaMessage(sampleItems, { shopName: 'Bismillah', language: 'en', city: 'Lahore' });
  const msgHinglish = formatKiryanaMessage(sampleItems, { shopName: 'Bismillah', language: 'hinglish', city: 'Lahore' });
  const msgUr = formatKiryanaMessage(sampleItems, { shopName: 'Bismillah', language: 'ur', city: 'Lahore' });
  assert(msgEn.includes('Assalam-o-Alaikum Bismillah') && msgEn.includes('2 kg'), 'English kiryana message failed');
  assert(msgHinglish.includes('Salam Bismillah bhai') && msgHinglish.includes('bhej dein'), 'Hinglish kiryana message failed');
  assert(msgUr.includes('السلام علیکم') && msgUr.includes('بھجوا دیں'), 'Urdu kiryana message failed');

  // 5. Outbound click opt-out respected
  const gDb = getDb();
  const optUser = createUser(gDb, { name: 'OptOutUser', email: `opt-${Date.now()}@example.com`, passwordHash: 'hash' });
  updateUserGrocerySettings(gDb, optUser.id, { analyticsOptOut: true });
  const clickRes = recordOutboundClick(gDb, optUser.id, { storeId: 'metro-online', itemName: 'Rice' });
  assert(!clickRes.recorded && clickRes.reason === 'opted_out', 'Opt-out must prevent recording outbound click');
  const clickCount = gDb.prepare('SELECT COUNT(*) AS cnt FROM outbound_clicks WHERE user_id = ?').get(optUser.id).cnt;
  assert(clickCount === 0, 'No outbound_clicks row should exist when opted out');

  console.log('✓ Phase 20 Grocery Store Links, Pack-Size Rounding, Kiryana WhatsApp & Opt-Out passed.');

  console.log('\n[Test 21] Verifying Recipe YouTube Videos, Grounding & Search URL Encoding...');
  const { attachVerifiedRecipeVideos, loadRecipeVideos } = await import('./server/rag/recipeVideos.js');
  const { buildYoutubeSearchUrl } = await import('./src/utils/youtubeHelpers.js');
  const { parseIso8601Duration } = await import('./scripts/fetch-recipe-videos.js');

  const videosMap = loadRecipeVideos(true);
  assert(Object.keys(videosMap).length >= 115, 'recipe_videos.json must cover all recipes');
  const validStatuses = new Set(['needs_review', 'approved', 'rejected']);
  for (const [id, v] of Object.entries(videosMap)) {
    assert(validStatuses.has(v.status), `Invalid status for ${id}: ${v.status}`);
    if (v.status === 'approved') {
      assert(typeof v.videoId === 'string' && v.videoId.length > 0, `Approved recipe ${id} must have videoId`);
    }
  }

  const videoOut = attachVerifiedRecipeVideos([
    {
      title: 'Biryani',
      sourceRecipeId: 'chicken-biryani-001',
      videoId: 'FAKE_AI_ID',
      videoUrl: 'https://evil.example.com/v.mp4',
      youtubeUrl: 'https://youtube.com/watch?v=FAKE',
    },
    {
      title: 'Unknown Dish',
      sourceRecipeId: 'unknown-recipe-id-xyz',
      videoId: 'FAKE2',
    },
  ]);
  assert(videoOut[0].videoId !== 'FAKE_AI_ID' && !videoOut[0].videoUrl && !videoOut[0].youtubeUrl, 'Model-invented video fields must be stripped');
  assert(videoOut[1].videoId === null, 'Unknown recipeId must yield videoId=null');

  const urduSearch = buildYoutubeSearchUrl('چکن بریانی & کڑاہی');
  assert(
    urduSearch.startsWith('https://www.youtube.com/results?search_query=') &&
      urduSearch.includes(encodeURIComponent('چکن بریانی & کڑاہی recipe')),
    'YouTube search URL must properly encode Urdu and special characters'
  );

  assert(parseIso8601Duration('PT12M34S') === 754, 'Duration PT12M34S should be 754s');
  assert(parseIso8601Duration('PT1H5M') === 3900, 'Duration PT1H5M should be 3900s');

  console.log('✓ Phase 21 Recipe YouTube Videos, Grounding & Search URL Encoding passed.');

  // =========================================================
  // TEST 22: Free Beta Mode (PREMIUM_ENABLED=false), Fair-Use Limits & Gemini 429 Circuit Breaker
  // =========================================================
  console.log('\n[Test 22] Verifying Free Beta Mode, Fair-Use Limits & Gemini 429 Circuit Breaker...');
  const { resetFairUseRateLimitsForTests } = await import('./server/middleware/usageLimits.js');
  const { resetGeminiCircuitBreakerForTests, isGeminiCircuitOpen } = await import('./server/index.js');

  const savedPremium = process.env.PREMIUM_ENABLED;
  const savedDailyLimit = process.env.FAIR_USE_DAILY_AI_LIMIT;
  const savedMinuteLimit = process.env.FAIR_USE_MAX_PER_MINUTE;

  try {
    process.env.PREMIUM_ENABLED = 'false';
    process.env.FAIR_USE_DAILY_AI_LIMIT = '2';
    process.env.FAIR_USE_MAX_PER_MINUTE = '10';
    resetFairUseRateLimitsForTests();
    resetGeminiCircuitBreakerForTests();

    const betaDb = initDb(':memory:');
    let llmCallCount = 0;
    const betaApp = createApp({
      getDb: () => betaDb,
      generateText: async () => {
        llmCallCount += 1;
        const err = new Error('429 RESOURCE_EXHAUSTED: Gemini quota exceeded');
        err.status = 429;
        throw err;
      },
    });

    const cfgRes = await invokeApp(betaApp, { method: 'GET', url: '/api/config' });
    assert(
      cfgRes.status === 200 && cfgRes.body.premiumEnabled === false && cfgRes.body.betaFree === true,
      `Expected /api/config premiumEnabled=false, got ${JSON.stringify(cfgRes.body)}`
    );

    const betaReg = await invokeApp(betaApp, {
      url: '/api/auth/register',
      body: {
        name: 'Beta User',
        email: 'betauser@pasand.ai',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      },
    });
    assert(betaReg.status === 201 && betaReg.body.token, 'Beta user registration failed');
    const betaAuthHeader = { authorization: `Bearer ${betaReg.body.token}` };

    // Multiple meal plans & WhatsApp export must NEVER return 402/403
    const p1 = await invokeApp(betaApp, {
      url: '/api/planner/generate',
      headers: betaAuthHeader,
      body: { occasionMode: 'normal', familySize: 4 },
    });
    const p2 = await invokeApp(betaApp, {
      url: '/api/planner/generate',
      headers: betaAuthHeader,
      body: { occasionMode: 'eid', familySize: 4, keepLocked: false },
    });
    assert(p1.status === 201 && p2.status === 201, `Beta meal plans must succeed without 402 (got ${p1.status}, ${p2.status})`);

    const expRes = await invokeApp(betaApp, {
      url: `/api/planner/${p2.body.plan.id}/export`,
      headers: betaAuthHeader,
    });
    assert(expRes.status === 200, `Beta shopping export must succeed without 403 (got ${expRes.status})`);

    // Deterministic features must NOT consume AI fair-use quota; 1st AI recommend triggers 429 breaker + fallback
    const rec1 = await invokeApp(betaApp, {
      url: '/api/recommend',
      headers: betaAuthHeader,
      body: { category: 'recipes', freeText: 'chicken biryani dinner' },
    });
    assert(rec1.status === 200 && rec1.body.fallbackFromLocal === true, '1st AI call on 429 should serve local fallback');
    assert(isGeminiCircuitOpen(), 'Gemini 429 should open global circuit breaker');
    assert(llmCallCount === 1, `Expected 1 LLM call before breaker opened, got ${llmCallCount}`);

    // 2nd AI recommend while circuit is open must NOT call LLM again, and still returns 200 fallback
    const rec2 = await invokeApp(betaApp, {
      url: '/api/recommend',
      headers: betaAuthHeader,
      body: { category: 'recipes', freeText: 'mutton karahi lunch' },
    });
    assert(rec2.status === 200 && rec2.body.fallbackFromLocal === true, '2nd AI call should still serve local fallback');
    assert(llmCallCount === 1, `Circuit breaker should skip LLM call (expected 1, got ${llmCallCount})`);

    // 3rd AI recommend exceeds FAIR_USE_DAILY_AI_LIMIT=2 -> 429 polite message (never 402!)
    const rec3 = await invokeApp(betaApp, {
      url: '/api/recommend',
      headers: betaAuthHeader,
      body: { category: 'recipes', freeText: 'nihari breakfast' },
    });
    assert(
      rec3.status === 429 &&
        rec3.body.code === 'fair_use_exceeded' &&
        rec3.body.upgradeRequired === false &&
        rec3.body.error.includes('Daily fair-use limit reached'),
      `Expected 429 fair_use_exceeded, got ${rec3.status}: ${JSON.stringify(rec3.body)}`
    );
  } finally {
    resetGeminiCircuitBreakerForTests();
    resetFairUseRateLimitsForTests();
    if (savedPremium === undefined) delete process.env.PREMIUM_ENABLED;
    else process.env.PREMIUM_ENABLED = savedPremium;
    if (savedDailyLimit === undefined) delete process.env.FAIR_USE_DAILY_AI_LIMIT;
    else process.env.FAIR_USE_DAILY_AI_LIMIT = savedDailyLimit;
    if (savedMinuteLimit === undefined) delete process.env.FAIR_USE_MAX_PER_MINUTE;
    else process.env.FAIR_USE_MAX_PER_MINUTE = savedMinuteLimit;
  }

  console.log('✓ Phase 22 Free Beta Mode, Fair-Use Limits & Gemini 429 Circuit Breaker passed.');

  // =========================================================
  // TEST 23: Expanded Datasets (300+ Recipes, 80+ Travel, 80+ Fashion), Course Backfill & Travel Region Filter
  // =========================================================
  console.log('\n[Test 23] Verifying Expanded Datasets, Course Backfill & Travel Region Filter...');
  const { deriveCourse } = await import('./server/rag/enrich.js');
  assert(deriveCourse({ recipe_name: 'Imli Ki Chutney', category: 'Condiment' }) === 'sauce_chutney', 'Chutney must classify as sauce_chutney');
  assert(deriveCourse({ recipe_name: 'Roghni Naan', category: 'Bread' }) === 'bread', 'Naan must classify as bread');
  assert(deriveCourse({ recipe_name: 'Sindhi Biryani', category: 'Main Course' }) === 'rice', 'Biryani must classify as rice');

  const { resetTravelCache } = await import('./server/rag/travel.js');
  resetTravelCache();
  const allTravel = loadTravelDestinations();
  assert(allTravel.length >= 80, `Expected 80+ travel destinations, got ${allTravel.length}`);
  const balochHits = retrieveTravelDestinations({ preferences: { region: 'Balochistan' }, limit: 6 }, allTravel);
  assert(
    balochHits.hits.length > 0 && balochHits.hits.every((d) => String(d.province).toLowerCase().includes('balochistan')),
    'Travel region filter for Balochistan must return only Balochistan destinations'
  );

  const fashionList = JSON.parse(fs.readFileSync('data/fashion_catalog.json', 'utf8'));
  assert(fashionList.length >= 80, `Expected 80+ fashion catalog items, got ${fashionList.length}`);

  console.log('✓ Phase 23 Expanded Datasets, Course Backfill & Travel Region Filter passed.');

  // =========================================================
  // TEST 24: Pakistani Fashion Brand Links, Query Encoding, Gender Selection & Unverified Gate
  // =========================================================
  console.log('\n[Test 24] Verifying Fashion Brand Links, Query Encoding, Gender Filter & Production Gate...');
  const {
    buildBrandUrl,
    getBrandLinksForOutfit,
    attachVerifiedBrandLinks,
    loadFashionBrands,
  } = await import('./server/services/fashionBrandService.js');

  const allBrands = loadFashionBrands();
  assert(allBrands.length >= 15, `Expected 15+ fashion brands, got ${allBrands.length}`);

  const sampleBrand = allBrands.find((b) => b.id === 'khaadi');
  const encodedBrandUrl = buildBrandUrl(sampleBrand, 'کڑھائی & lawn kurta');
  assert(
    encodedBrandUrl.url.includes(encodeURIComponent('کڑھائی & lawn kurta')) &&
      encodedBrandUrl.url.startsWith('https://'),
    `Brand URL must safely encode Urdu & special characters: ${encodedBrandUrl.url}`
  );

  // Male outfit must NOT include women-only brands like sana-safinaz or maria-b
  const maleLinks = getBrandLinksForOutfit(
    { title: 'Ivory Jamawar Groom Sherwani', gender: 'male', catalogItemIds: ['ivory-jamawar-sherwani-59'] },
    { preferences: { budget: 'Mid-range' }, brands: allBrands, allowUnverified: true, limit: 5 }
  );
  assert(
    maleLinks.length >= 3 &&
      maleLinks.every((l) => l.brandId !== 'sana-safinaz' && l.brandId !== 'maria-b' && l.label.startsWith('Find at ')),
    `Male brand links should exclude women-only brands: ${JSON.stringify(maleLinks)}`
  );

  // Unverified brands hidden when allowUnverified=false (production default)
  const prodHidden = getBrandLinksForOutfit(
    { title: 'Lawn Suit', gender: 'female' },
    { brands: allBrands, allowUnverified: false, limit: 5 }
  );
  assert(prodHidden.length === 0, 'Unverified brands must be hidden when allowUnverified=false');

  // Approved exact product overrides search label & URL
  const exactLinks = getBrandLinksForOutfit(
    { title: 'Embroidered Lawn 3-Piece Suit', gender: 'female', catalogItemIds: ['embroidered-lawn-3piece-01'] },
    {
      brands: allBrands,
      allowUnverified: true,
      products: [
        {
          id: 'p1',
          brandId: 'khaadi',
          catalogItemId: 'embroidered-lawn-3piece-01',
          title: 'Khaadi Lawn 3pc',
          productUrl: 'https://pk.khaadi.com/product/lawn-3pc',
          priceRange: 'Rs. 4,500',
          status: 'approved',
        },
      ],
      limit: 5,
    }
  );
  const khaadiExact = exactLinks.find((l) => l.brandId === 'khaadi');
  assert(
    khaadiExact &&
      khaadiExact.isExactProduct === true &&
      khaadiExact.label === 'View this item at Khaadi' &&
      khaadiExact.url === 'https://pk.khaadi.com/product/lawn-3pc',
    `Expected exact product link for Khaadi, got ${JSON.stringify(khaadiExact)}`
  );

  // AI-invented URLs must always be stripped by attachVerifiedBrandLinks
  const sanitizedOutfits = attachVerifiedBrandLinks(
    [
      {
        title: 'AI Outfit',
        gender: 'female',
        url: 'https://evil-ai-shop.example/buy',
        productUrl: 'https://evil-ai-shop.example/item',
        shoppingLinks: ['https://evil-ai-shop.example'],
        pieces: [{ item: 'Kurta', notes: 'Cotton', url: 'https://evil-ai-shop.example/p' }],
      },
    ],
    {},
    { brands: allBrands, allowUnverified: true }
  );
  assert(
    !sanitizedOutfits[0].url &&
      !sanitizedOutfits[0].productUrl &&
      !sanitizedOutfits[0].shoppingLinks &&
      !sanitizedOutfits[0].pieces[0].url &&
      sanitizedOutfits[0].brandLinks.length >= 3,
    'attachVerifiedBrandLinks must strip AI-invented URLs and attach verified brandLinks'
  );

  console.log('✓ Phase 24 Fashion Brand Links, Query Encoding, Gender Filter & Production Gate passed.');

  // =========================================================
  // TEST 25: Travel Agency Links, Matching, Consent, Rate Limit, Lead Deletion & AI Stripping
  // =========================================================
  console.log('\n[Test 25] Verifying Travel Agencies, Matching, Consent, Rate Limit & Lead Deletion...');
  const {
    loadTravelAgencies,
    matchAgenciesForItinerary,
    attachVerifiedAgencies,
  } = await import('./server/services/travelAgencyService.js');

  const exampleAgencies = loadTravelAgencies({ includeExamples: true });
  assert(exampleAgencies.length >= 2, 'Expected example agencies in travel_agencies.json');

  // Production mode hides exampleOnly entries
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const prodAgencies = loadTravelAgencies();
  process.env.NODE_ENV = prevNodeEnv;
  assert(prodAgencies.every((a) => !a.exampleOnly), 'exampleOnly agencies must be hidden in production');

  // Matching ranks verified first and returns [] on unmatched region
  const customAgencies = [
    { ...exampleAgencies[0], id: 'unverified-hunza', verificationStatus: 'unverified', sponsored: true },
    { ...exampleAgencies[0], id: 'verified-hunza', verificationStatus: 'verified', sponsored: false },
  ];
  const hunzaMatches = matchAgenciesForItinerary(
    { destination: 'Hunza Valley, Gilgit-Baltistan', days: [{ day: '1', plan: 'Arrive' }] },
    { budget: 'Moderate' },
    { agencies: customAgencies, limit: 3 }
  );
  assert(hunzaMatches.length === 2 && hunzaMatches[0].id === 'verified-hunza', 'Verified agency must rank first');

  const noMatch = matchAgenciesForItinerary(
    { destination: 'Ziarat Juniper Forest, Balochistan' },
    {},
    { agencies: customAgencies, limit: 3 }
  );
  assert(noMatch.length === 0, 'Unmatched region must return empty agencies array (no random agencies)');

  // AI-invented agency fields must be stripped
  const strippedItineraries = attachVerifiedAgencies(
    [
      {
        title: 'Hunza Trip',
        destination: 'Hunza Valley',
        agencyName: 'Fake AI Tours',
        agencyPhone: '+923009999999',
        agencyUrl: 'https://fake-ai.example',
        agencies: [{ name: 'Fake AI Agency' }],
      },
    ],
    {},
    { agencies: customAgencies }
  );
  assert(
    !strippedItineraries[0].agencyName &&
      !strippedItineraries[0].agencyPhone &&
      !strippedItineraries[0].agencyUrl &&
      strippedItineraries[0].agencies.every((a) => a.id === 'verified-hunza' || a.id === 'unverified-hunza'),
    'AI-invented agency data must be stripped'
  );

  // HTTP tests: consent required, honeypot blocked, max 3 leads/day, lead deletion
  const leadDb = initDb(':memory:');
  let mailedCount = 0;
  const leadApp = createApp({
    getDb: () => leadDb,
    mailer: () => { mailedCount += 1; },
  });
  const leadUser = await invokeApp(leadApp, {
    url: '/api/auth/register',
    body: {
      name: 'Traveler One',
      email: 'traveler@pasand.ai',
      password: 'Password123!',
      confirmPassword: 'Password123!',
    },
  });
  const leadHeaders = { authorization: `Bearer ${leadUser.body.token}` };

  // Consent=false rejected with 400
  const noConsentRes = await invokeApp(leadApp, {
    url: '/api/travel/leads',
    headers: leadHeaders,
    body: {
      agencyId: 'example-karakoram-expeditions',
      name: 'Traveler One',
      phone: '+923001234567',
      travelers: 2,
      consent: false,
    },
  });
  assert(noConsentRes.status === 400, `Consent=false must be rejected with 400, got ${noConsentRes.status}`);

  // Honeypot filled rejected with 400
  const hpRes = await invokeApp(leadApp, {
    url: '/api/travel/leads',
    headers: leadHeaders,
    body: {
      agencyId: 'example-karakoram-expeditions',
      name: 'Bot',
      phone: '+923001234567',
      consent: true,
      website_hp: 'http://spam.example',
    },
  });
  assert(hpRes.status === 400, `Honeypot non-empty must be rejected, got ${hpRes.status}`);

  // Create 3 valid leads -> 4th hits daily rate limit 429
  let createdLeadId = null;
  for (let i = 0; i < 3; i++) {
    const okLead = await invokeApp(leadApp, {
      url: '/api/travel/leads',
      headers: leadHeaders,
      body: {
        agencyId: 'example-karakoram-expeditions',
        destination: 'Hunza Valley',
        name: 'Traveler One',
        phone: '+923001234567',
        travelers: 3,
        consent: true,
      },
    });
    assert(okLead.status === 201 && okLead.body.lead?.id, `Lead #${i + 1} should succeed`);
    createdLeadId = okLead.body.lead.id;
  }
  assert(mailedCount === 3, `Expected 3 agency lead emails mocked, got ${mailedCount}`);

  const rateLimitedLead = await invokeApp(leadApp, {
    url: '/api/travel/leads',
    headers: leadHeaders,
    body: {
      agencyId: 'example-karakoram-expeditions',
      destination: 'Skardu',
      name: 'Traveler One',
      phone: '+923001234567',
      consent: true,
    },
  });
  assert(rateLimitedLead.status === 429, `4th lead same day must return 429, got ${rateLimitedLead.status}`);

  // List & Delete lead
  const listLeads = await invokeApp(leadApp, { method: 'GET', url: '/api/travel/leads', headers: leadHeaders });
  assert(listLeads.status === 200 && listLeads.body.leads.length === 3, 'Expected 3 saved leads');

  const delLead = await invokeApp(leadApp, {
    method: 'DELETE',
    url: `/api/travel/leads/${createdLeadId}`,
    headers: leadHeaders,
  });
  assert(delLead.status === 200 && delLead.body.deleted === true, 'Lead deletion failed');

  const listAfterDel = await invokeApp(leadApp, { method: 'GET', url: '/api/travel/leads', headers: leadHeaders });
  assert(listAfterDel.body.leads.length === 2, 'Expected 2 leads after deletion');

  console.log('✓ Phase 25 Travel Agencies, Matching, Consent, Rate Limit & Lead Deletion passed.');

  // =========================================================
  // TEST 26: Mobile Capacitor Bearer Auth, Refresh Token, Invalid Token & Cookie CSRF Preservation
  // =========================================================
  console.log('\n[Test 26] Verifying Mobile Bearer Auth, Refresh Token, CORS & Cookie CSRF...');
  const mobDb = initDb(':memory:');
  const mobApp = createApp({ getDb: () => mobDb });

  // Mobile register with X-Client: mobile returns accessToken + refreshToken
  const mobReg = await invokeApp(mobApp, {
    url: '/api/auth/register',
    headers: { 'x-client': 'mobile' },
    body: {
      name: 'Mobile User',
      email: 'mobile@pasand.ai',
      password: 'Password123!',
      confirmPassword: 'Password123!',
    },
  });
  assert(
    mobReg.status === 201 && mobReg.body.accessToken && mobReg.body.refreshToken,
    `Mobile register must return accessToken and refreshToken, got ${JSON.stringify(mobReg.body)}`
  );

  // Mobile login with X-Client: mobile returns accessToken + refreshToken
  const mobLogin = await invokeApp(mobApp, {
    url: '/api/auth/login',
    headers: { 'x-client': 'mobile' },
    body: { email: 'mobile@pasand.ai', password: 'Password123!' },
  });
  assert(
    mobLogin.status === 200 && mobLogin.body.accessToken && mobLogin.body.refreshToken,
    'Mobile login must return accessToken and refreshToken'
  );

  // Protected GET & mutating POST work with Bearer token WITHOUT CSRF cookie
  const mobMe = await invokeApp(mobApp, {
    method: 'GET',
    url: '/api/auth/me',
    headers: { authorization: `Bearer ${mobLogin.body.accessToken}` },
  });
  assert(mobMe.status === 200 && mobMe.body.user?.email === 'mobile@pasand.ai', 'Bearer GET /api/auth/me failed');

  const mobNotify = await invokeApp(mobApp, {
    url: '/api/travel/notify',
    headers: { authorization: `Bearer ${mobLogin.body.accessToken}` },
    body: { region: 'Hunza' },
  });
  assert(mobNotify.status === 201, `Bearer POST without CSRF must succeed, got ${mobNotify.status}`);

  // Refresh token cannot be used directly on protected route
  const refreshAsAccess = await invokeApp(mobApp, {
    method: 'GET',
    url: '/api/auth/me',
    headers: { authorization: `Bearer ${mobLogin.body.refreshToken}` },
  });
  assert(refreshAsAccess.status === 401, 'Refresh token must be rejected as access token');

  // Invalid bearer token returns 401
  const badBearer = await invokeApp(mobApp, {
    method: 'GET',
    url: '/api/auth/me',
    headers: { authorization: 'Bearer invalid.jwt.token' },
  });
  assert(badBearer.status === 401, 'Invalid bearer token must return 401');

  // Refresh endpoint issues rotated accessToken + refreshToken
  const refreshRes = await invokeApp(mobApp, {
    url: '/api/auth/refresh',
    body: { refreshToken: mobLogin.body.refreshToken },
  });
  assert(
    refreshRes.status === 200 && refreshRes.body.accessToken && refreshRes.body.refreshToken,
    `Refresh endpoint failed: ${refreshRes.status}`
  );

  // Cookie session STILL requires CSRF token on mutations
  const cookieOnlyMutation = await invokeApp(mobApp, {
    url: '/api/travel/notify',
    headers: { cookie: `recs_auth=${encodeURIComponent(mobLogin.body.accessToken)}; recs_csrf=abc123` },
    body: { region: 'Skardu' },
  });
  assert(cookieOnlyMutation.status === 403, `Cookie mutation without x-csrf-token must return 403, got ${cookieOnlyMutation.status}`);

  console.log('✓ Phase 26 Mobile Bearer Auth, Refresh Token, CORS & Cookie CSRF passed.');

  console.log('\n--- ALL TESTS PASSED SUCCESSFULLY ---');
}

runTests().catch((err) => {
  console.error('\n✗ TEST FAILED:', err.message);
  process.exit(1);
});
