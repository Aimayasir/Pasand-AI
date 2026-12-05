import express from 'express';
import { z } from 'zod';
import { listAllRecipesFromDb } from '../models/recipeModel.js';
import { getPreferencesByUserId } from '../models/preferencesModel.js';
import { listFeedbackByCategory } from '../models/feedbackModel.js';
import { addShoppingItems } from '../models/shoppingListModel.js';
import {
  getLatestMealPlan,
  getMealPlanById,
  removeMealPlanSlot,
  saveMealPlan,
  updateMealPlanSlot,
} from '../models/mealPlanModel.js';
import {
  getWeeklyPeriodKey,
  incrementUsageCounter,
  listFamilyProfiles,
} from '../models/subscriptionModel.js';
import {
  generateWeeklyMealPlan,
  mergeMealPlanIngredients,
  pickSwapRecipe,
} from '../services/mealPlannerService.js';
import { requireMealPlanQuota, requireShoppingExportAccess } from '../middleware/usageLimits.js';

const generatePlanSchema = z.object({
  occasionMode: z.enum(['normal', 'ramadan', 'eid', 'guests']).default('normal'),
  familySize: z.number().int().min(1).max(20).default(4),
  dailyBudgetRs: z.number().positive().max(100000).nullable().optional(),
  keepLocked: z.boolean().default(true),
  weekStart: z.string().max(20).optional(),
});

const patchSlotSchema = z.object({
  action: z.enum(['lock', 'unlock', 'swap']),
});

export function createPlannerRouter({ getDb, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const db = getDb();
    const plan = getLatestMealPlan(db, req.user.id);
    const familyProfiles = listFamilyProfiles(db, req.user.id);
    return res.json({ plan, familyProfiles });
  });

  router.post('/generate', requireMealPlanQuota(getDb), (req, res) => {
    const parsed = generatePlanSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid meal plan options.',
      });
    }

    const db = getDb();
    const { occasionMode, familySize, dailyBudgetRs = null, keepLocked, weekStart } = parsed.data;
    const savedPrefs = getPreferencesByUserId(db, req.user.id);
    const feedback = listFeedbackByCategory(db, req.user.id, 'recipes');
    const recipes = listAllRecipesFromDb(db);
    const familyProfiles = listFamilyProfiles(db, req.user.id);

    const existingPlan = keepLocked ? getLatestMealPlan(db, req.user.id) : null;
    const existingLockedItems =
      existingPlan && existingPlan.occasionMode === occasionMode
        ? existingPlan.items.filter((it) => it.locked)
        : [];

    const generated = generateWeeklyMealPlan({
      recipes,
      preferences: savedPrefs.food,
      familyProfiles,
      feedback,
      occasionMode,
      familySize,
      dailyBudgetRs,
      existingLockedItems,
    });

    const weekStartStr = weekStart || new Date().toISOString().slice(0, 10);
    const saved = saveMealPlan(db, req.user.id, {
      weekStart: weekStartStr,
      occasionMode: generated.occasionMode,
      familySize: generated.familySize,
      dailyBudgetRs: generated.dailyBudgetRs,
      note: generated.note,
      items: generated.items,
    });

    incrementUsageCounter(db, req.user.id, 'meal_plans', getWeeklyPeriodKey());
    return res.status(201).json({ plan: saved });
  });

  router.patch('/:planId/items/:itemId', (req, res) => {
    const parsed = patchSlotSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'action must be lock, unlock, or swap.' });
    }

    const db = getDb();
    const plan = getMealPlanById(db, req.user.id, req.params.planId);
    if (!plan) {
      return res.status(404).json({ error: 'Meal plan not found.' });
    }

    const slotItem = plan.items.find((i) => i.id === Number(req.params.itemId));
    if (!slotItem) {
      return res.status(404).json({ error: 'Meal plan slot not found.' });
    }

    const { action } = parsed.data;
    if (action === 'lock' || action === 'unlock') {
      const updated = updateMealPlanSlot(db, req.user.id, plan.id, slotItem.id, {
        locked: action === 'lock',
      });
      return res.json({ plan: updated });
    }

    // Swap with next best unused match
    const recipes = listAllRecipesFromDb(db);
    const savedPrefs = getPreferencesByUserId(db, req.user.id);
    const feedback = listFeedbackByCategory(db, req.user.id, 'recipes');
    const familyProfiles = listFamilyProfiles(db, req.user.id);
    const usedIds = new Set(plan.items.map((i) => String(i.recipeId)));

    const nextBest = pickSwapRecipe({
      recipes,
      preferences: savedPrefs.food,
      familyProfiles,
      feedback,
      occasionMode: plan.occasionMode,
      slot: slotItem.slot,
      usedRecipeIds: usedIds,
      dailyBudgetRs: plan.dailyBudgetRs,
      familySize: slotItem.servings,
    });

    if (!nextBest) {
      return res.status(409).json({
        error: 'No other unique recipe matches your strict diet/allergy filters for this slot.',
      });
    }

    const updated = updateMealPlanSlot(db, req.user.id, plan.id, slotItem.id, {
      recipeId: nextBest.recipeId,
      recipeName: nextBest.recipeName,
      perServingCostRs: nextBest.perServingCostRs,
    });
    return res.json({ plan: updated });
  });

  router.delete('/:planId/items/:itemId', (req, res) => {
    const db = getDb();
    const updated = removeMealPlanSlot(db, req.user.id, req.params.planId, req.params.itemId);
    if (!updated) {
      return res.status(404).json({ error: 'Meal plan not found.' });
    }
    return res.json({ plan: updated });
  });

  router.post('/:planId/shopping-list', (req, res) => {
    const db = getDb();
    const plan = getMealPlanById(db, req.user.id, req.params.planId);
    if (!plan) {
      return res.status(404).json({ error: 'Meal plan not found.' });
    }

    const recipes = listAllRecipesFromDb(db);
    const recipesById = new Map(recipes.map((r) => [String(r.id), r]));
    const merged = mergeMealPlanIngredients(plan.items, recipesById);

    const saveToList = req.body?.saveToList !== false;
    if (saveToList && merged.items.length > 0) {
      addShoppingItems(db, req.user.id, {
        recipeTitle: `Weekly Plan (${plan.occasionMode})`,
        items: merged.items.map((it) => ({
          name: it.name,
          quantity: it.quantity,
          category: it.category,
        })),
      });
    }

    return res.json(merged);
  });

  router.post('/:planId/export', requireShoppingExportAccess(getDb), (req, res) => {
    const db = getDb();
    const plan = getMealPlanById(db, req.user.id, req.params.planId);
    if (!plan) {
      return res.status(404).json({ error: 'Meal plan not found.' });
    }

    const recipes = listAllRecipesFromDb(db);
    const recipesById = new Map(recipes.map((r) => [String(r.id), r]));
    const merged = mergeMealPlanIngredients(plan.items, recipesById);

    const lines = [`*PakRecommend Weekly Shopping List (${plan.occasionMode.toUpperCase()})*`];
    const groups = new Map();
    for (const it of merged.items) {
      if (!groups.has(it.category)) groups.set(it.category, []);
      groups.get(it.category).push(it);
    }
    for (const [cat, list] of groups.entries()) {
      lines.push(`\n*${cat.toUpperCase()}*`);
      for (const item of list) {
        lines.push(`- ${item.quantity ? `${item.quantity} ` : ''}${item.name}`);
      }
    }
    lines.push(`\nEstimated Total: ${merged.costLabel}`);

    const shareText = lines.join('\n');
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

    return res.json({
      ...merged,
      shareText,
      whatsappUrl,
    });
  });

  return router;
}
