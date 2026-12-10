import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { enrichRecipes } from '../server/rag/enrich.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RECIPES_PATH = path.join(ROOT, 'data', 'pakistani_recipes.json');

function inc(map, key) {
  const k = key || 'Unknown';
  map[k] = (map[k] || 0) + 1;
}

function main() {
  const raw = JSON.parse(fs.readFileSync(RECIPES_PATH, 'utf8'));
  const recipes = enrichRecipes(raw);

  const byCourse = {};
  const byRegion = {};
  const byDiet = {};
  const bySpice = {};
  const byTime = { under30: 0, medium30to60: 0, slowOver60: 0 };

  let breakfast = 0;
  let quickUnder30 = 0;
  let vegetarianOrVegan = 0;
  let ramadan = 0;
  let eidFestive = 0;
  let riceDishes = 0;
  let daalSabzi = 0;
  let breads = 0;
  let condimentsSalads = 0;
  let soupsLight = 0;
  let streetSnacks = 0;
  let beverages = 0;
  let desserts = 0;
  let kidsFriendly = 0;
  let needsReview = 0;

  for (const r of recipes) {
    inc(byCourse, r.course);
    inc(byRegion, r.region);
    inc(byDiet, r.diet);
    inc(bySpice, r.spiceLevel);

    if (r.totalMinutes <= 30) {
      byTime.under30 += 1;
      quickUnder30 += 1;
    } else if (r.totalMinutes <= 60) {
      byTime.medium30to60 += 1;
    } else {
      byTime.slowOver60 += 1;
    }

    if (r.dataStatus === 'ai_drafted_needs_review') needsReview += 1;

    const text = `${r.recipe_name} ${r.category} ${(r.tags || []).join(' ')}`.toLowerCase();
    if (r.diet === 'Vegetarian' || r.diet === 'Vegan') vegetarianOrVegan += 1;
    if (r.course === 'breakfast_main' || /(breakfast|nashta|sehri|paratha|omelette|halwa puri)/.test(text)) breakfast += 1;
    if (/(ramadan|iftar|sehri|pakora|samosa|chaat|dahi|sharbat|rooh|khajoor|dates|fruit chaat|haleem|nihari|chana)/.test(text)) ramadan += 1;
    if (/(eid|festive|biryani|korma|qorma|sheer|kheer|zarda|rasmalai|gulab jamun|nihari|sajji|roast|chargha|shahi|mutton)/.test(text)) eidFestive += 1;
    if (r.course === 'rice') riceDishes += 1;
    if (/(dal|daal|lentil|sabzi|palak|bhindi|aloo|gobi|baingan|tinda|karela|saag|chana|rajma|lobia|turai|kaddu|mutter|matar)/.test(text) && r.diet !== 'Non-Vegetarian') daalSabzi += 1;
    if (r.course === 'bread') breads += 1;
    if (r.course === 'sauce_chutney' || r.course === 'salad' || /\braita\b/.test(text)) condimentsSalads += 1;
    if (r.course === 'soup' || /(yakhni|soup|shorba|light|steamed|grilled|healthy|low-oil|salad|kachumber)/.test(text)) soupsLight += 1;
    if (r.course === 'snack' || /(chaat|samosa|pakora|gol gappay|dahi bhalla|bun kebab|roll|tikka|kebab|kachori|fries|street)/.test(text)) streetSnacks += 1;
    if (r.course === 'beverage') beverages += 1;
    if (r.course === 'dessert') desserts += 1;
    if (r.spiceLevel === 'Mild' && /(sweet|kheer|halwa|fries|nugget|cutlet|paratha|rice|pulao|pasta|macaroni|milk|shake|lassi|omelette|egg|sandwich|roll|tikka|chicken|potato|aloo|dessert|pancake|toast|kids)/.test(text)) {
      kidsFriendly += 1;
    }
  }

  const targets = [
    { label: 'Total Recipes', actual: recipes.length, target: 300 },
    { label: 'Breakfast (nashta)', actual: breakfast, target: 25 },
    { label: 'Quick weeknight (<= 30 min)', actual: quickUnder30, target: 40 },
    { label: 'Vegetarian / Vegan', actual: vegetarianOrVegan, target: 60 },
    { label: 'Ramadan / Iftar / Sehri', actual: ramadan, target: 25 },
    { label: 'Eid & Festive', actual: eidFestive, target: 25 },
    { label: 'Rice dishes (biryani/pulao/khichdi)', actual: riceDishes, target: 20 },
    { label: 'Daals & Sabzi', actual: daalSabzi, target: 40 },
    { label: 'Breads (roti/naan/paratha/kulcha)', actual: breads, target: 15 },
    { label: 'Chutneys, Raitas & Salads', actual: condimentsSalads, target: 20 },
    { label: 'Soups & Light/Healthy', actual: soupsLight, target: 15 },
    { label: 'Street Snacks & Chaat', actual: streetSnacks, target: 25 },
    { label: 'Beverages (lassi/sharbat/kahwa/chai)', actual: beverages, target: 15 },
    { label: 'Desserts & Mithai', actual: desserts, target: 25 },
    { label: 'Kids-friendly (mild)', actual: kidsFriendly, target: 15 },
  ];

  console.log(`\n=== PASAND AI RECIPE COVERAGE REPORT (${recipes.length} recipes, ${needsReview} ai_drafted_needs_review) ===\n`);
  console.log('By Course:', byCourse);
  console.log('By Region:', byRegion);
  console.log('By Diet:  ', byDiet);
  console.log('By Spice: ', bySpice);
  console.log('By Time:  ', byTime);

  console.log('\nTarget Coverage Check:');
  console.log('-'.repeat(68));
  for (const t of targets) {
    const gap = Math.max(0, t.target - t.actual);
    const status = gap === 0 ? 'OK' : `GAP -${gap}`;
    console.log(`${t.label.padEnd(38)} | ${String(t.actual).padStart(3)} / ${String(t.target).padStart(3)} | ${status}`);
  }
}

main();
