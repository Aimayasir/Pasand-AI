function hydrateMealPlan(planRow, itemRows = []) {
  if (!planRow) return null;
  return {
    id: planRow.id,
    userId: planRow.user_id,
    weekStart: planRow.week_start,
    occasionMode: planRow.occasion_mode,
    familySize: planRow.family_size,
    dailyBudgetRs: planRow.daily_budget_rs,
    note: planRow.note || '',
    createdAt: planRow.created_at,
    updatedAt: planRow.updated_at,
    items: itemRows.map((it) => ({
      id: it.id,
      mealPlanId: it.meal_plan_id,
      dayIndex: it.day_index,
      slot: it.slot,
      recipeId: it.recipe_id,
      recipeName: it.recipe_name,
      servings: it.servings,
      perServingCostRs: it.per_serving_cost_rs,
      locked: Boolean(it.locked),
    })),
  };
}

export function getLatestMealPlan(db, userId) {
  const plan = db
    .prepare('SELECT * FROM meal_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(Number(userId));
  if (!plan) return null;

  const items = db
    .prepare('SELECT * FROM meal_plan_items WHERE meal_plan_id = ? ORDER BY day_index ASC, id ASC')
    .all(Number(plan.id));
  return hydrateMealPlan(plan, items);
}

export function getMealPlanById(db, userId, planId) {
  const plan = db
    .prepare('SELECT * FROM meal_plans WHERE id = ? AND user_id = ?')
    .get(Number(planId), Number(userId));
  if (!plan) return null;

  const items = db
    .prepare('SELECT * FROM meal_plan_items WHERE meal_plan_id = ? ORDER BY day_index ASC, id ASC')
    .all(Number(plan.id));
  return hydrateMealPlan(plan, items);
}

export function saveMealPlan(db, userId, { weekStart, occasionMode = 'normal', familySize = 4, dailyBudgetRs = null, note = '', items = [] }) {
  db.exec('BEGIN');
  let planId;
  try {
    const info = db
      .prepare(`
        INSERT INTO meal_plans (user_id, week_start, occasion_mode, family_size, daily_budget_rs, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        Number(userId),
        String(weekStart),
        String(occasionMode),
        Number(familySize) || 4,
        dailyBudgetRs !== null && dailyBudgetRs !== undefined ? Number(dailyBudgetRs) : null,
        String(note || '')
      );

    planId = Number(info.lastInsertRowid);
    const insertItem = db.prepare(`
      INSERT INTO meal_plan_items (
        meal_plan_id, day_index, slot, recipe_id, recipe_name, servings, per_serving_cost_rs, locked
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of items) {
      insertItem.run(
        planId,
        Number(item.dayIndex),
        String(item.slot),
        String(item.recipeId),
        String(item.recipeName),
        Number(item.servings) || 4,
        item.perServingCostRs !== null && item.perServingCostRs !== undefined
          ? Number(item.perServingCostRs)
          : null,
        item.locked ? 1 : 0
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getMealPlanById(db, userId, planId);
}

export function updateMealPlanSlot(db, userId, planId, itemId, updates = {}) {
  const plan = getMealPlanById(db, userId, planId);
  if (!plan) return null;

  const existing = plan.items.find((i) => i.id === Number(itemId));
  if (!existing) return null;

  const nextLocked = updates.locked !== undefined ? (updates.locked ? 1 : 0) : existing.locked ? 1 : 0;
  const nextRecipeId = updates.recipeId !== undefined ? String(updates.recipeId) : existing.recipeId;
  const nextRecipeName = updates.recipeName !== undefined ? String(updates.recipeName) : existing.recipeName;
  const nextCost =
    updates.perServingCostRs !== undefined ? updates.perServingCostRs : existing.perServingCostRs;

  db.prepare(`
    UPDATE meal_plan_items
    SET locked = ?, recipe_id = ?, recipe_name = ?, per_serving_cost_rs = ?
    WHERE id = ? AND meal_plan_id = ?
  `).run(nextLocked, nextRecipeId, nextRecipeName, nextCost, Number(itemId), Number(planId));

  db.prepare("UPDATE meal_plans SET updated_at = datetime('now') WHERE id = ?").run(Number(planId));
  return getMealPlanById(db, userId, planId);
}

export function removeMealPlanSlot(db, userId, planId, itemId) {
  const plan = getMealPlanById(db, userId, planId);
  if (!plan) return null;

  db.prepare('DELETE FROM meal_plan_items WHERE id = ? AND meal_plan_id = ?').run(
    Number(itemId),
    Number(planId)
  );
  db.prepare("UPDATE meal_plans SET updated_at = datetime('now') WHERE id = ?").run(Number(planId));
  return getMealPlanById(db, userId, planId);
}
