import express from 'express';
import { z } from 'zod';
import { listAllRecipesFromDb } from '../models/recipeModel.js';
import { recipeMatchesAllergies, recipeMatchesDietPreference } from '../rag/diet.js';
import { computeRecipeCost } from '../rag/cost.js';
import { getApprovedRecipeVideo } from '../rag/recipeVideos.js';
import { generateText } from '../llm.js';

const translateSchema = z.object({
  language: z.enum(['en', 'ur', 'hinglish']),
  steps: z.array(z.string().min(1)).max(50).optional(),
});

export function createRecipesRouter({ getDb, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const db = getDb();
    const { search = '', diet = '', spice = '', category = '', maxMinutes = '' } = req.query || {};
    const q = String(search).trim().toLowerCase();
    const maxMin = Number(maxMinutes);

    let rows = listAllRecipesFromDb(db);
    if (diet && diet !== 'All' && diet !== 'Any Diet') {
      rows = rows.filter((r) => recipeMatchesDietPreference(r.diet, diet));
    }
    if (req.query?.allergies && req.query.allergies !== 'None') {
      rows = rows.filter((r) => recipeMatchesAllergies(r.allergens, String(req.query.allergies)));
    }
    if (spice && spice !== 'All') {
      rows = rows.filter((r) => r.spiceLevel.toLowerCase() === String(spice).toLowerCase());
    }
    if (category && category !== 'All') {
      rows = rows.filter((r) => r.category.toLowerCase() === String(category).toLowerCase());
    }
    if (Number.isFinite(maxMin) && maxMin > 0) {
      rows = rows.filter((r) => r.totalMinutes <= maxMin);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.recipe_name.toLowerCase().includes(q) ||
          r.region.toLowerCase().includes(q) ||
          (r.ingredients || []).some((i) => String(i.name || '').toLowerCase().includes(q))
      );
    }

    const enriched = rows.map((r) => {
      const cost = computeRecipeCost(r.ingredients, { servings: r.servings || 4 });
      const vid = getApprovedRecipeVideo(r.id);
      return {
        ...r,
        costLabel: cost.costLabel,
        perServingRs: cost.perServingRs,
        videoId: vid?.videoId || null,
        videoTitle: vid?.videoTitle || null,
        channelName: vid?.channelName || null,
      };
    });

    return res.json({ recipes: enriched, total: enriched.length });
  });

  router.get('/:id', (req, res) => {
    const db = getDb();
    const id = String(req.params.id || '').trim();
    const rows = listAllRecipesFromDb(db);
    const match = rows.find((r) => String(r.id) === id);
    if (!match) {
      return res.status(404).json({ error: 'Recipe not found.' });
    }
    const cost = computeRecipeCost(match.ingredients, { servings: match.servings || 4 });
    const vid = getApprovedRecipeVideo(match.id);
    return res.json({
      recipe: {
        ...match,
        costLabel: cost.costLabel,
        perServingRs: cost.perServingRs,
        videoId: vid?.videoId || null,
        videoTitle: vid?.videoTitle || null,
        channelName: vid?.channelName || null,
      },
    });
  });

  router.post('/:id/translate', async (req, res) => {
    const parsed = translateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid translation request.' });
    }

    const db = getDb();
    const recipeId = String(req.params.id || '').trim();
    const { language, steps: bodySteps } = parsed.data;

    let sourceSteps = bodySteps;
    if (!sourceSteps || sourceSteps.length === 0) {
      const rows = listAllRecipesFromDb(db);
      const match = rows.find((r) => String(r.id) === recipeId);
      if (!match) {
        return res.status(404).json({ error: 'Recipe not found.' });
      }
      sourceSteps = match.instructions || [];
    }

    if (language === 'en') {
      return res.json({
        recipeId,
        language: 'en',
        steps: sourceSteps,
        cached: true,
        aiTranslated: false,
      });
    }

    // Check DB cache first
    const cachedRow = db
      .prepare('SELECT steps_json FROM recipe_translations WHERE recipe_id = ? AND language = ?')
      .get(recipeId, language);
    if (cachedRow) {
      try {
        const cachedSteps = JSON.parse(cachedRow.steps_json);
        if (Array.isArray(cachedSteps) && cachedSteps.length > 0) {
          return res.json({
            recipeId,
            language,
            steps: cachedSteps,
            cached: true,
            aiTranslated: true,
          });
        }
      } catch {
        // Ignore corrupt cache and re-translate
      }
    }

    const targetLangDesc =
      language === 'ur'
        ? 'natural Urdu in Arabic/Nastaliq script (اردو)'
        : 'friendly Pakistani Hinglish (Roman Urdu mixed with simple English cooking terms)';

    const translateFn = req.app?.locals?.generateText || generateText;
    try {
      const raw = await translateFn({
        system: `Translate cooking recipe steps accurately into ${targetLangDesc}. Keep quantities, temperatures, and durations exact. Return ONLY a JSON object: {"steps": ["step 1", "step 2", ...]}.`,
        user: JSON.stringify({ steps: sourceSteps }),
        temperature: 0.2,
      });
      const jsonMatch = String(raw || '').match(/\{[\s\S]*\}/);
      const parsedOut = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(raw);
      const translatedSteps = Array.isArray(parsedOut?.steps) && parsedOut.steps.length > 0
        ? parsedOut.steps.map((s) => String(s))
        : sourceSteps;

      db.prepare(`
        INSERT INTO recipe_translations (recipe_id, language, steps_json)
        VALUES (?, ?, ?)
        ON CONFLICT(recipe_id, language) DO UPDATE SET steps_json = excluded.steps_json
      `).run(recipeId, language, JSON.stringify(translatedSteps));

      return res.json({
        recipeId,
        language,
        steps: translatedSteps,
        cached: false,
        aiTranslated: true,
      });
    } catch (err) {
      return res.status(503).json({
        error: 'Translation service is temporarily unavailable. Showing English steps.',
        details: err.message,
      });
    }
  });

  return router;
}
