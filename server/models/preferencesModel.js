function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function normalizeFashionGender(val) {
  const s = String(val || '').trim().toLowerCase();
  if (['female', 'women', 'woman', 'ladies'].includes(s)) return 'female';
  if (['male', 'men', 'man', 'gents'].includes(s)) return 'male';
  return 'both';
}

export function formatPreferencesRow(row) {
  if (!row) return null;
  return {
    food: {
      diet: row.food_diet,
      spiceLevel: row.food_spice,
      allergies: row.food_allergies,
      cookingTime: row.food_cooking_time,
    },
    fashion: {
      style: row.fashion_style,
      colors: row.fashion_colors,
      size: row.fashion_size,
      budget: row.fashion_budget,
      fashionGender: normalizeFashionGender(row.fashion_gender || 'both'),
      preferredBrands: safeJsonParse(row.fashion_preferred_brands, []),
    },
    travel: {
      budget: row.travel_budget,
      days: row.travel_days,
      interests: safeJsonParse(row.travel_interests, ['mountains', 'heritage', 'food']),
    },
    updatedAt: row.updated_at,
  };
}

export function getPreferencesByUserId(db, userId) {
  let row = db.prepare('SELECT * FROM preferences WHERE user_id = ?').get(Number(userId));
  if (!row) {
    db.prepare('INSERT OR IGNORE INTO preferences (user_id) VALUES (?)').run(Number(userId));
    row = db.prepare('SELECT * FROM preferences WHERE user_id = ?').get(Number(userId));
  }
  return formatPreferencesRow(row);
}

export function updatePreferencesByUserId(db, userId, payload = {}) {
  const current = getPreferencesByUserId(db, userId);
  const food = { ...current.food, ...(payload.food || {}) };
  const fashion = { ...current.fashion, ...(payload.fashion || {}) };
  const travel = { ...current.travel, ...(payload.travel || {}) };

  const allergiesVal = Array.isArray(food.allergies)
    ? food.allergies.length > 0
      ? food.allergies.map((a) => String(a).trim()).filter(Boolean).join(', ')
      : 'None'
    : String(food.allergies || 'None').trim() || 'None';

  const colorsVal = Array.isArray(fashion.colors)
    ? fashion.colors.map((c) => String(c).trim()).filter(Boolean).join(', ') || 'Neutral & Earth Tones'
    : String(fashion.colors || 'Neutral & Earth Tones');

  const cookingTimeVal = String(food.cookingTime || food.preferredCookingTime || '20 - 30 minutes');
  const travelDaysVal = String(travel.days || travel.tripLength || '5 - 7 Days (1 Week)');

  const interests = Array.isArray(travel.interests)
    ? travel.interests.map((i) => String(i).trim()).filter(Boolean).slice(0, 10)
    : current.travel.interests;

  const preferredBrands = Array.isArray(fashion.preferredBrands)
    ? fashion.preferredBrands.map((b) => String(b).trim()).filter(Boolean).slice(0, 30)
    : Array.isArray(current.fashion?.preferredBrands)
      ? current.fashion.preferredBrands
      : [];

  db.prepare(`
    UPDATE preferences SET
      food_diet = ?,
      food_spice = ?,
      food_allergies = ?,
      food_cooking_time = ?,
      fashion_style = ?,
      fashion_colors = ?,
      fashion_size = ?,
      fashion_budget = ?,
      fashion_gender = ?,
      fashion_preferred_brands = ?,
      travel_budget = ?,
      travel_days = ?,
      travel_interests = ?,
      updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    String(food.diet || 'Any Diet'),
    String(food.spiceLevel || 'Medium'),
    allergiesVal,
    cookingTimeVal,
    String(fashion.style || 'Modern Eastern & Smart Casual'),
    colorsVal,
    String(fashion.size || 'M'),
    String(fashion.budget || 'Mid-range (Rs)'),
    normalizeFashionGender(fashion.fashionGender || fashion.audience || current.fashion?.fashionGender || 'both'),
    JSON.stringify(preferredBrands),
    String(travel.budget || 'Mid-range (Rs)'),
    travelDaysVal,
    JSON.stringify(interests),
    Number(userId)
  );

  return getPreferencesByUserId(db, userId);
}
