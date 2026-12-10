import { deriveAllergens, deriveDiet } from './diet.js';
import { deriveTags, parseMinutes, slugId, totalRecipeMinutes } from './recipes.js';

export const VALID_REGIONS = [
  'Punjabi',
  'Sindhi',
  'Pashtun',
  'Balochi',
  'Kashmiri',
  'Gilgit-Baltistan',
  'Karachi',
  'Mughlai',
  'Pan-Pakistani',
];

export const VALID_COURSES = [
  'breakfast_main',
  'main',
  'side',
  'bread',
  'rice',
  'soup',
  'snack',
  'beverage',
  'dessert',
  'sauce_chutney',
  'salad',
];

const REGION_PATTERNS = [
  ['Punjabi', /\b(punjabi|lahori|sarson ka saag|makki ki roti|amritsari|multani|chargha|murgh channay|kunna|chiniot|sialkoti|gujranwala)\b/i],
  ['Sindhi', /\b(sindhi|sai bhaji|palla|koki|bhugal|thadal|seyal|hyderabadi|shikarpuri)\b/i],
  ['Pashtun', /\b(pashtun|peshawari|chapli|kabuli|namkeen rosh|rosh|charsi|shinwari|kahwa|mantu|dumpukht|landhi|patta tikka)\b/i],
  ['Balochi', /\b(balochi|sajji|khaddi|kaak|khad|baloch|gwadar|makran)\b/i],
  ['Kashmiri', /\b(kashmiri|rogan josh|gushtaba|haak|noon chai|shab deg|tabak maaz|yakhni pulao|rista)\b/i],
  ['Gilgit-Baltistan', /\b(gilgit|baltistan|hunza|skardu|chapshuro|mamtu|diram|tumoro|harissa|shahi tukra|buckwheat|apricot)\b/i],
  ['Karachi', /\b(karachi|bun kebab|burns road|katakat|nihari|student biryani|gol gappay|dahi puri|prawn karahi|memoni|khausa)\b/i],
  ['Mughlai', /\b(mughlai|shahi|badami|malai|nawabi|murgh musallam|sheermal|rezala|korma|zafrani)\b/i],
];

export function deriveCourseWithConfidence(recipe) {
  if (recipe?.course && VALID_COURSES.includes(recipe.course)) {
    return { course: recipe.course, uncertain: false };
  }
  const name = String(recipe?.recipe_name || '').toLowerCase();
  const cat = String(recipe?.category || '').toLowerCase();
  const text = `${name} ${cat}`;

  if (/\b(chutney|raita|pickle|achaar|achar|sauce|imli|tamarind|dip|mint sauce)\b/.test(name)) {
    return { course: 'sauce_chutney', uncertain: false };
  }
  if (/\b(salad|kachumber|kachumar)\b/.test(name)) {
    return { course: 'salad', uncertain: false };
  }
  if (/\b(chai|tea|kahwa|qahwa|lassi|sharbat|shake|juice|thadal|soda|drink|beverage|falooda|sattu|coffee|kashmiri chai)\b/.test(text)) {
    return { course: 'beverage', uncertain: false };
  }
  if (/\b(kheer|halwa|gulab jamun|jalebi|barfi|burfi|rasmalai|zarda|firni|phirni|shahi tukray|tukda|sheer khurma|seviyan|gajar|mithai|ladoo|rasgulla|kulfi|dessert|sweet|petha|sohan|tukhm|lab-e-shireen)\b/.test(text)) {
    return { course: 'dessert', uncertain: false };
  }
  if (/\b(soup|yakhni|shorba|broth)\b/.test(name)) {
    return { course: 'soup', uncertain: false };
  }
  if (/\b(naan|roti|paratha|chapati|kulcha|sheermal|taftan|puri|bhatura|kaak|makki ki roti|besan ki roti|bread)\b/.test(name) && !/\b(halwa puri|aloo paratha|keema paratha|anda paratha|chana)\b/.test(name)) {
    return { course: 'bread', uncertain: false };
  }
  if (/\b(biryani|pulao|pilaf|khichdi|tahari|tehri|chawal|rice|kabuli)\b/.test(name)) {
    return { course: 'rice', uncertain: false };
  }
  if (/\b(omelette|omlet|anda|egg|halwa puri|nihari|paya|chana|channay|suji|paratha|breakfast|nashta|sehri|shakshuka|khagina)\b/.test(text)) {
    return { course: 'breakfast_main', uncertain: false };
  }
  if (/\b(samosa|pakora|chaat|gol gappay|pani puri|dahi bhalla|dahi bara|roll|kebab|kabab|tikka|bun kebab|cutlet|fries|snack|nimko|kachori|patties|papri)\b/.test(text)) {
    return { course: 'snack', uncertain: false };
  }
  if (/\b(side|bharta|bhartha|mixed vegetable|aloo jeera|jeera aloo|aloo zeera)\b/.test(text)) {
    return { course: 'side', uncertain: false };
  }
  if (/\b(karahi|korma|qorma|handi|haleem|dal|daal|gosht|masala|curry|saag|palak|bhindi|gobi|keema|qeema|nihari|sajji|rosh|chargha|main course|lunch|dinner)\b/.test(text)) {
    return { course: 'main', uncertain: false };
  }
  return { course: 'main', uncertain: true };
}

export function deriveCourse(recipe) {
  return deriveCourseWithConfidence(recipe).course;
}

export function deriveRegion(recipe) {
  if (recipe?.region && VALID_REGIONS.includes(recipe.region)) {
    return recipe.region;
  }
  const haystack = `${recipe?.recipe_name || ''} ${recipe?.cuisine || ''}`;
  for (const [region, pattern] of REGION_PATTERNS) {
    if (pattern.test(haystack)) return region;
  }
  return 'Pan-Pakistani';
}

function parseSimpleQty(quantityStr) {
  const s = String(quantityStr || '').trim();
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)/);
  if (frac && Number(frac[2]) > 0) return Number(frac[1]) / Number(frac[2]);
  const num = s.match(/(\d+(?:\.\d+)?)/);
  return num ? Number(num[1]) : 1;
}

export function deriveSpiceLevel(ingredients = []) {
  const list = Array.isArray(ingredients) ? ingredients : [];
  let score = 0;

  for (const ing of list) {
    const name = String(typeof ing === 'string' ? ing : ing?.name || ing?.item || '').toLowerCase();
    const qtyStr = String(typeof ing === 'object' && ing ? ing.quantity || ing.qty || '' : '').toLowerCase();
    const qty = parseSimpleQty(qtyStr);
    const isTbsp = /\btablespoons?|tbsp\b/i.test(qtyStr);
    const tspFactor = isTbsp ? 3 : 1;

    if (/\b(red chili powder|red chili flakes|cayenne|chilli powder|chili powder|paprika)\b/.test(name)) {
      score += qty * tspFactor * 2.0;
    } else if (/\b(dried red chil|whole red chil)\b/.test(name)) {
      score += qty * 0.7;
    } else if (/\bgreen chil/.test(name)) {
      score += qty * 0.6;
    } else if (/\b(nihari masala|biryani masala|tikka masala|karahi masala|haleem masala|achar gosht masala)\b/.test(name)) {
      score += (isTbsp ? qty * 1.5 : qty * 0.6);
    } else if (/\b(korma masala|chaat masala|black pepper|white pepper|jalapeno)\b/.test(name)) {
      score += qty * tspFactor * 0.5;
    }
  }

  if (score < 1.0) return 'Mild';
  if (score < 4.5) return 'Medium';
  return 'Hot';
}

export function deriveDifficulty(recipe, totalMinutes) {
  const steps = Array.isArray(recipe?.instructions) ? recipe.instructions.length : 0;
  const mins = Number.isFinite(totalMinutes) ? totalMinutes : totalRecipeMinutes(recipe);
  const noCook = parseMinutes(recipe?.cooking_time) === 0;
  if ((noCook && steps <= 7) || (mins <= 35 && steps <= 6)) return 'Easy';
  if (mins >= 90 || steps >= 10) return 'Hard';
  return 'Medium';
}

export function deriveMainProtein(ingredients = []) {
  const names = (Array.isArray(ingredients) ? ingredients : [])
    .map((i) => String(typeof i === 'string' ? i : i?.name || i?.item || '').toLowerCase())
    .join(' | ');

  if (/\b(fish|rahu|rohu|singhara|pomfret|surmai|palla|salmon|tuna|prawn|prawns|shrimp|machli|jhinga|seafood)\b/.test(names)) {
    return 'Fish / Seafood';
  }
  if (/\b(mutton|lamb|goat|trotters|paya)\b/.test(names)) {
    return 'Mutton / Goat';
  }
  if (/\bbeef\b/.test(names)) {
    return 'Beef';
  }
  if (/\bchicken\b/.test(names)) {
    return 'Chicken';
  }
  if (/\b(egg|eggs|anda|anday)\b/.test(names)) {
    return 'Egg';
  }
  if (/\bpaneer\b/.test(names)) {
    return 'Paneer';
  }
  if (/\b(dal|lentil|lentils|chickpea|chickpeas|chana|chanay|rajma|lobia|black-eyed peas|kidney beans|moong|masoor|mash|haleem mix|gram flour|besan|sattu)\b/.test(names)) {
    return 'Lentils / Legumes';
  }
  if (/\b(milk|yogurt|yoghurt|dahi|khoya|paneer)\b/.test(names)) {
    return 'Dairy';
  }
  return 'Plant / Vegetable';
}

export function enrichRecipe(recipe, index) {
  const id = slugId(recipe.recipe_name, index);
  const diet = deriveDiet(recipe.ingredients);
  const allergens = deriveAllergens(recipe.ingredients);
  const region = deriveRegion(recipe);
  const spiceLevel = deriveSpiceLevel(recipe.ingredients);
  const totalMinutes = totalRecipeMinutes(recipe);
  const isNoCook = parseMinutes(recipe.cooking_time) === 0;
  const difficulty = deriveDifficulty(recipe, totalMinutes);
  const mainProtein = deriveMainProtein(recipe.ingredients);
  const { course, uncertain: courseUncertain } = deriveCourseWithConfidence(recipe);
  const tags = deriveTags(recipe);

  return {
    ...recipe,
    id,
    diet,
    allergens,
    region,
    spiceLevel,
    difficulty,
    mainProtein,
    course,
    courseUncertain,
    isNoCook,
    totalMinutes,
    tags,
    dataStatus: recipe.dataStatus || 'verified',
  };
}

export function enrichRecipes(recipes = []) {
  return (Array.isArray(recipes) ? recipes : []).map((r, idx) => enrichRecipe(r, idx));
}

export function formatDerivedReviewMarkdown(enriched = []) {
  const lines = [
    '# Derived Recipe Labels Review',
    '',
    `Total recipes: ${enriched.length}`,
    '',
    '| # | id | Recipe | Diet | Allergens | Region | Spice | Difficulty | Main Protein | No-Cook | Total Min | Source |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];

  enriched.forEach((r, idx) => {
    const allergens = r.allergens.length > 0 ? r.allergens.join(', ') : 'none';
    const src = r.source || 'curated';
    lines.push(
      `| ${idx + 1} | \`${r.id}\` | ${r.recipe_name} | ${r.diet} | ${allergens} | ${r.region} | ${r.spiceLevel} | ${r.difficulty} | ${r.mainProtein} | ${r.isNoCook ? 'Yes' : 'No'} | ${r.totalMinutes} | ${src} |`
    );
  });

  return `${lines.join('\n')}\n`;
}
