import { scoreRecipeForUser } from './recipeScorer.js';
import { computeRecipeCost, normalizeIngredientName, parseQuantity } from '../rag/cost.js';
import { recipeMatchesAllergies, recipeMatchesDietPreference } from '../rag/diet.js';
import { getVerifiedRecipeImage } from '../rag/recipeImages.js';
import { getApprovedRecipeVideo } from '../rag/recipeVideos.js';

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function getSlotsForOccasion(occasionMode = 'normal') {
  if (occasionMode === 'ramadan') return ['sehri', 'iftar'];
  return ['breakfast', 'lunch', 'dinner'];
}

export function mergeAllergiesForProfiles(primaryAllergies = '', familyProfiles = []) {
  const tokens = new Set();
  const addTokens = (val) => {
    const list = Array.isArray(val) ? val : String(val || '').split(/[,;]+/);
    for (const item of list) {
      const clean = String(item || '').trim();
      if (clean && clean.toLowerCase() !== 'none') {
        tokens.add(clean);
      }
    }
  };
  addTokens(primaryAllergies);
  for (const fp of familyProfiles) {
    addTokens(fp?.allergies || []);
  }
  return tokens.size > 0 ? Array.from(tokens).join(', ') : 'None';
}

function occasionAndSlotBonus(recipe, slot, occasionMode) {
  const cat = String(recipe.category || '').toLowerCase();
  const name = String(recipe.recipe_name || '').toLowerCase();
  const tags = (recipe.tags || []).map((t) => String(t).toLowerCase()).join(' ');
  const text = `${cat} ${name} ${tags}`;

  const course = String(recipe.course || '').toLowerCase();
  const NON_MEAL_COURSES = new Set(['side', 'sauce_chutney', 'salad', 'beverage', 'dessert', 'bread']);
  let bonus = 0;

  if (slot === 'breakfast' || slot === 'sehri') {
    if (course === 'breakfast_main' || course === 'bread') bonus += 2.5;
    else if (NON_MEAL_COURSES.has(course)) bonus -= 6.0;
    if (/(breakfast|nashta|paratha|egg|omelette|halwa|puri|chai|lassi|khichdi|oats)/.test(text)) {
      bonus += 3.0;
    }
    if (slot === 'sehri' && /(lassi|paratha|yogurt|dahi|egg|keema|nihari|chai)/.test(text)) {
      bonus += 1.5;
    }
  } else if (slot === 'iftar') {
    if (course === 'snack' || course === 'beverage' || course === 'dessert') bonus += 2.5;
    else if (course === 'sauce_chutney') bonus -= 4.0;
    if (/(snack|chaat|pakora|samosa|roll|fruit|drink|sharbat|rooh|chana|dahi|tikka|kebab)/.test(text)) {
      bonus += 3.2;
    }
  } else if (slot === 'lunch') {
    if (course === 'main' || course === 'rice' || course === 'soup') bonus += 2.0;
    else if (NON_MEAL_COURSES.has(course)) bonus -= 8.0;
    if (/(lunch|main|dal|daal|rice|pulao|sabzi|curry|bhindi|aloo|palak|raita|salad)/.test(text)) {
      bonus += 2.2;
    }
  } else if (slot === 'dinner') {
    if (course === 'main' || course === 'rice' || course === 'soup') bonus += 2.0;
    else if (NON_MEAL_COURSES.has(course)) bonus -= 8.0;
    if (/(dinner|main|karahi|biryani|korma|nihari|haleem|kebab|tikka|gosht|handi|pulao)/.test(text)) {
      bonus += 2.2;
    }
  }

  if (occasionMode === 'eid') {
    if (/(biryani|pulao|korma|nihari|kheer|sheer|halwa|gulab|kebab|tikka|karahi|mutton|festive)/.test(text)) {
      bonus += 3.5;
    }
  } else if (occasionMode === 'guests') {
    if (/(biryani|pulao|karahi|korma|kebab|tikka|handi|nihari|kheer|raita|naan)/.test(text)) {
      bonus += 3.0;
    }
  }

  return bonus;
}

function getPerServingCost(recipe, servings) {
  const cost = computeRecipeCost(recipe.ingredients || [], {
    servings: Number(servings) || Number(recipe.servings) || 4,
  });
  return cost.perServingRs !== null && Number.isFinite(cost.perServingRs)
    ? cost.perServingRs
    : null;
}

export function generateWeeklyMealPlan({
  recipes = [],
  preferences = {},
  familyProfiles = [],
  feedback = {},
  occasionMode = 'normal',
  familySize = 4,
  dailyBudgetRs = null,
  existingLockedItems = [],
}) {
  const slots = getSlotsForOccasion(occasionMode);
  const targetServings =
    occasionMode === 'guests'
      ? Math.max(Number(familySize) || 4, 6)
      : Math.max(1, Number(familySize) || 4);

  const mergedAllergies = mergeAllergiesForProfiles(preferences?.allergies, familyProfiles);
  const effectivePrefs = {
    ...preferences,
    allergies: mergedAllergies,
  };

  // Pre-filter strictly for diet & combined family allergies
  const safeRecipes = recipes.filter(
    (r) =>
      recipeMatchesDietPreference(r.diet, effectivePrefs.diet) &&
      recipeMatchesAllergies(r.allergens, effectivePrefs.allergies)
  );

  const lockedMap = new Map();
  const usedRecipeIds = new Set();
  for (const item of existingLockedItems) {
    if (item && item.locked) {
      const key = `${item.dayIndex ?? item.day_index}:${item.slot}`;
      lockedMap.set(key, item);
      if (item.recipeId || item.recipe_id) {
        usedRecipeIds.add(String(item.recipeId || item.recipe_id));
      }
    }
  }

  const slotBudget =
    dailyBudgetRs && Number(dailyBudgetRs) > 0 ? Number(dailyBudgetRs) / slots.length : null;

  const items = [];
  let occasionMismatchCount = 0;

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    for (const slot of slots) {
      const lockKey = `${dayIndex}:${slot}`;
      const locked = lockedMap.get(lockKey);
      if (locked) {
        items.push({
          dayIndex,
          slot,
          recipeId: String(locked.recipeId || locked.recipe_id),
          recipeName: locked.recipeName || locked.recipe_name,
          servings: targetServings,
          perServingCostRs: locked.perServingCostRs ?? locked.per_serving_cost_rs ?? null,
          locked: true,
        });
        continue;
      }

      const candidates = safeRecipes
        .filter((r) => !usedRecipeIds.has(String(r.id)))
        .map((r) => {
          let score = scoreRecipeForUser(r, effectivePrefs, feedback, '');
          const occBonus = occasionAndSlotBonus(r, slot, occasionMode);
          score += occBonus;
          const perServing = getPerServingCost(r, targetServings);
          if (slotBudget !== null && perServing !== null) {
            if (perServing <= slotBudget) score += 1.5;
            else score -= 3.0;
          }
          return { recipe: r, score, occBonus, perServing };
        })
        .sort((a, b) => b.score - a.score);

      if (candidates.length === 0) {
        continue;
      }

      const chosen = candidates[0];
      if (occasionMode !== 'normal' && chosen.occBonus <= 0) {
        occasionMismatchCount += 1;
      }

      usedRecipeIds.add(String(chosen.recipe.id));
      items.push({
        dayIndex,
        slot,
        recipeId: String(chosen.recipe.id),
        recipeName: chosen.recipe.recipe_name,
        servings: targetServings,
        perServingCostRs: chosen.perServing,
        locked: false,
      });
    }
  }

  let note = '';
  if (safeRecipes.length < 7 * slots.length) {
    note = `Only ${safeRecipes.length} recipes matched your strict diet/allergy filters, so some slots could not be filled without repeating.`;
  } else if (occasionMismatchCount > 0) {
    note = `Some ${occasionMode} slots were filled with the closest matching Pakistani recipes from our dataset.`;
  }

  return {
    occasionMode,
    familySize: targetServings,
    dailyBudgetRs: dailyBudgetRs ? Number(dailyBudgetRs) : null,
    slots,
    items,
    note,
  };
}

export function pickSwapRecipe({
  recipes = [],
  preferences = {},
  familyProfiles = [],
  feedback = {},
  occasionMode = 'normal',
  slot = 'lunch',
  usedRecipeIds = new Set(),
  dailyBudgetRs = null,
  familySize = 4,
}) {
  const mergedAllergies = mergeAllergiesForProfiles(preferences?.allergies, familyProfiles);
  const effectivePrefs = { ...preferences, allergies: mergedAllergies };

  const safeRecipes = recipes.filter(
    (r) =>
      !usedRecipeIds.has(String(r.id)) &&
      recipeMatchesDietPreference(r.diet, effectivePrefs.diet) &&
      recipeMatchesAllergies(r.allergens, effectivePrefs.allergies)
  );

  const slots = getSlotsForOccasion(occasionMode);
  const slotBudget =
    dailyBudgetRs && Number(dailyBudgetRs) > 0 ? Number(dailyBudgetRs) / slots.length : null;

  const ranked = safeRecipes
    .map((r) => {
      let score = scoreRecipeForUser(r, effectivePrefs, feedback, '');
      score += occasionAndSlotBonus(r, slot, occasionMode);
      const perServing = getPerServingCost(r, familySize);
      if (slotBudget !== null && perServing !== null) {
        if (perServing <= slotBudget) score += 1.5;
        else score -= 3.0;
      }
      return { recipe: r, score, perServing };
    })
    .sort((a, b) => b.score - a.score);

  if (!ranked.length) return null;
  const vid = getApprovedRecipeVideo(String(ranked[0].recipe.id));
  return {
    recipeId: String(ranked[0].recipe.id),
    recipeName: ranked[0].recipe.recipe_name,
    perServingCostRs: ranked[0].perServing,
    imageUrl: getVerifiedRecipeImage(String(ranked[0].recipe.id))?.imageUrl || null,
    videoId: vid?.videoId || null,
    videoTitle: vid?.videoTitle || null,
    channelName: vid?.channelName || null,
  };
}

export function categorizeIngredient(name) {
  const s = String(name || '').toLowerCase();
  if (/(chicken|beef|mutton|lamb|keema|mince|fish|prawn|shrimp|meat|seekh|egg)/.test(s)) {
    return 'meat';
  }
  if (/(milk|yogurt|dahi|butter|ghee|cream|paneer|cheese|khoya)/.test(s)) {
    return 'dairy';
  }
  if (
    /(onion|tomato|potato|aloo|garlic|ginger|chili|chilli|coriander|cilantro|mint|spinach|palak|peas|matar|carrot|cauliflower|gobi|okra|bhindi|eggplant|brinjal|lemon|lime|cucumber|vegetable|capsicum|bell pepper)/.test(
      s
    )
  ) {
    return 'vegetables';
  }
  if (
    /(salt|turmeric|haldi|cumin|zeera|coriander powder|garam masala|cardamom|elaichi|clove|cinnamon|pepper|paprika|chili powder|red chili|saffron|bay leaf|fennel|saunf|fenugreek|kasuri|chaat masala|biryani masala|spice)/.test(
      s
    )
  ) {
    return 'spices';
  }
  return 'pantry';
}

function normalizeUnitForMerge(unit, qty) {
  const u = String(unit || '').toLowerCase().trim();
  if (!u) return { unit: '', qty };
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms') return { unit: 'g', qty: qty * 1000 };
  if (u === 'g' || u === 'gram' || u === 'grams') return { unit: 'g', qty };
  if (u === 'l' || u === 'liter' || u === 'litre' || u === 'liters') return { unit: 'ml', qty: qty * 1000 };
  if (u === 'ml' || u === 'milliliter' || u === 'milliliters') return { unit: 'ml', qty };
  if (u === 'tbsp' || u === 'tablespoon' || u === 'tablespoons') return { unit: 'tbsp', qty };
  if (u === 'tsp' || u === 'teaspoon' || u === 'teaspoons') return { unit: 'tsp', qty };
  if (u === 'cup' || u === 'cups') return { unit: 'cups', qty };
  if (u === 'piece' || u === 'pieces' || u === 'pcs') return { unit: 'pcs', qty };
  return { unit: u, qty };
}

function formatMergedQuantity(qty, unit) {
  if (!Number.isFinite(qty) || qty <= 0) return unit || 'as needed';
  if (unit === 'g' && qty >= 1000) {
    const kg = Math.round((qty / 1000) * 100) / 100;
    return `${kg} kg`;
  }
  if (unit === 'ml' && qty >= 1000) {
    const l = Math.round((qty / 1000) * 100) / 100;
    return `${l} L`;
  }
  const rounded = Math.round(qty * 100) / 100;
  return unit ? `${rounded} ${unit}` : String(rounded);
}

export function mergeMealPlanIngredients(planItems = [], recipesById = new Map()) {
  const merged = new Map();
  let totalCostRs = 0;
  let hasAnyPricedItem = false;
  const allScaledIngredients = [];

  for (const slotItem of planItems) {
    const recipe = recipesById.get(String(slotItem.recipeId || slotItem.recipe_id));
    if (!recipe) continue;

    const baseServings = Number(recipe.servings) || 4;
    const targetServings = Number(slotItem.servings) || baseServings;
    const scale = baseServings > 0 ? targetServings / baseServings : 1;

    const costRes = computeRecipeCost(recipe.ingredients || [], { servings: targetServings });
    if (costRes.totalRs !== null && Number.isFinite(costRes.totalRs)) {
      totalCostRs += costRes.totalRs;
      hasAnyPricedItem = true;
    }

    for (const ing of recipe.ingredients || []) {
      const rawName = String(ing?.name || ing?.item || '').trim();
      if (!rawName) continue;
      const normName = normalizeIngredientName(rawName) || rawName.toLowerCase();
      const parsed = parseQuantity(ing?.quantity ?? ing?.qty ?? '', ing?.unit ?? '');

      allScaledIngredients.push({
        name: rawName,
        quantity: !parsed.isPantryStaple && parsed.amount ? String(parsed.amount * scale) : String(ing?.quantity ?? ''),
        unit: parsed.unit || ing?.unit || '',
      });

      const category = categorizeIngredient(rawName);
      if (!parsed.isPantryStaple && Number.isFinite(parsed.amount) && parsed.amount > 0) {
        const scaledNum = parsed.amount * scale;
        const { unit, qty } = normalizeUnitForMerge(parsed.unit, scaledNum);
        const key = `${normName}::${unit}`;
        const existing = merged.get(key);
        if (existing) {
          existing.numericQty += qty;
          existing.quantity = formatMergedQuantity(existing.numericQty, unit);
        } else {
          merged.set(key, {
            name: rawName,
            normName,
            category,
            unit,
            numericQty: qty,
            quantity: formatMergedQuantity(qty, unit),
          });
        }
      } else {
        const key = `${normName}::pantry`;
        if (!merged.has(key)) {
          merged.set(key, {
            name: rawName,
            normName,
            category,
            unit: '',
            numericQty: null,
            quantity: String(ing?.quantity || 'to taste').trim(),
          });
        }
      }
    }
  }

  const items = Array.from(merged.values()).sort((a, b) =>
    a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
  );

  return {
    items,
    totalEstimatedCostRs: hasAnyPricedItem ? Math.round(totalCostRs) : null,
    costLabel: hasAnyPricedItem ? `Rs. ${Math.round(totalCostRs).toLocaleString()}` : 'estimate unavailable',
  };
}
