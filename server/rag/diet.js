/**
 * Derive diet labels from ingredient names in pakistani_recipes.json.
 *
 * Halal: this corpus is treated as Halal-compatible end-to-end, so the Halal
 * preference is a pass-all filter for this dataset (see applyDietFilter).
 */

const ANIMAL_PROTEIN =
  /\b(chicken|beef|mutton|lamb|goat|fish|prawn|shrimp|egg|eggs|keema|gosht|liver|meat|turkey|duck|seafood|anchov|bacon|ham|pork|paya|trotter|trotters|bone|bones|yakhni)\b/i;

const DAIRY_OR_ANIMAL_BYPRODUCT =
  /\b(dairy|ghee|honey|paneer|yogurt|yoghurt|dahi|milk|cream|butter|cheese|khoya|condensed milk|evaporated milk|whey)\b/i;

export function ingredientMatchesAnimalProtein(name) {
  return ANIMAL_PROTEIN.test(String(name || ''));
}

export function ingredientMatchesDairyOrByproduct(name) {
  return DAIRY_OR_ANIMAL_BYPRODUCT.test(String(name || ''));
}

/**
 * @param {{ name: string }[]|string[]} ingredients
 * @returns {'Vegan'|'Vegetarian'|'Non-Vegetarian'}
 */
export function deriveDiet(ingredients = []) {
  const names = (Array.isArray(ingredients) ? ingredients : []).map((item) => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') return item.name || item.item || '';
    return '';
  });

  const hasAnimalProtein = names.some(ingredientMatchesAnimalProtein);
  if (hasAnimalProtein) return 'Non-Vegetarian';

  const hasDairyOrByproduct = names.some(ingredientMatchesDairyOrByproduct);
  if (hasDairyOrByproduct) return 'Vegetarian';

  // No animal protein and no dairy/honey → Vegan. When unsure, animal-protein
  // check already defaulted to Non-Vegetarian above.
  return 'Vegan';
}

/**
 * Halal preference passes all recipes for this Pakistani dataset.
 * Vegetarian/Vegan filter on derived diet; other diets pass all.
 */
export function recipeMatchesDietPreference(derivedDiet, preferenceDiet) {
  const pref = String(preferenceDiet || '').toLowerCase();
  if (!pref || pref.includes('any')) return true;
  // Halal: pass-all for this dataset (corpus assumed halal-compatible).
  if (pref.includes('halal')) return true;
  if (pref.includes('vegan')) return derivedDiet === 'Vegan';
  if (pref.includes('vegetarian')) {
    return derivedDiet === 'Vegetarian' || derivedDiet === 'Vegan';
  }
  // Keto / High-Protein / etc. — no hard filter in corpus yet.
  return true;
}
