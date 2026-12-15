import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { enrichRecipes } from '../rag/enrich.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_DB_PATH = path.join(ROOT, 'data/app.db');
const RECIPES_PATH = path.join(ROOT, 'data/pakistani_recipes.json');

let dbInstance = null;

function runMigrations(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      theme TEXT NOT NULL DEFAULT 'light',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      food_diet TEXT NOT NULL DEFAULT 'Any Diet',
      food_spice TEXT NOT NULL DEFAULT 'Medium',
      food_allergies TEXT NOT NULL DEFAULT 'None',
      food_cooking_time TEXT NOT NULL DEFAULT '20 - 30 minutes',
      fashion_style TEXT NOT NULL DEFAULT 'Modern Eastern & Smart Casual',
      fashion_colors TEXT NOT NULL DEFAULT 'Neutral & Earth Tones',
      fashion_size TEXT NOT NULL DEFAULT 'M',
      fashion_budget TEXT NOT NULL DEFAULT 'Mid-range (Rs)',
      fashion_gender TEXT NOT NULL DEFAULT 'both',
      travel_budget TEXT NOT NULL DEFAULT 'Mid-range (Rs)',
      travel_days TEXT NOT NULL DEFAULT '5 - 7 Days (1 Week)',
      travel_interests TEXT NOT NULL DEFAULT '["mountains","heritage","food"]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      recipe_name TEXT NOT NULL,
      category TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'Pan-Pakistani',
      servings INTEGER NOT NULL DEFAULT 4,
      preparation_time TEXT NOT NULL,
      cooking_time TEXT NOT NULL,
      total_minutes INTEGER NOT NULL DEFAULT 30,
      diet TEXT NOT NULL,
      spice_level TEXT NOT NULL DEFAULT 'Medium',
      difficulty TEXT NOT NULL DEFAULT 'Medium',
      main_protein TEXT NOT NULL DEFAULT '',
      is_no_cook INTEGER NOT NULL DEFAULT 0,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      ingredients_json TEXT NOT NULL DEFAULT '[]',
      instructions_json TEXT NOT NULL DEFAULT '[]',
      serving_suggestions_json TEXT NOT NULL DEFAULT '[]',
      tags_json TEXT NOT NULL DEFAULT '[]',
      source TEXT
    );

    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      preferences_json TEXT NOT NULL,
      free_text TEXT NOT NULL DEFAULT '',
      recommendations_json TEXT NOT NULL,
      retrieval_fallback INTEGER NOT NULL DEFAULT 0,
      retrieval_fallback_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_history_user_created ON history(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      item_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, category, title)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      sentiment TEXT NOT NULL CHECK(sentiment IN ('like', 'dislike')),
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, category, title)
    );

    CREATE TABLE IF NOT EXISTS shopping_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_title TEXT NOT NULL DEFAULT '',
      item_name TEXT NOT NULL,
      quantity TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'pantry',
      checked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Lifestyle Chat',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meal_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      occasion_mode TEXT NOT NULL DEFAULT 'normal',
      family_size INTEGER NOT NULL DEFAULT 4,
      daily_budget_rs REAL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meal_plan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_plan_id INTEGER NOT NULL REFERENCES meal_plans(id) ON DELETE CASCADE,
      day_index INTEGER NOT NULL,
      slot TEXT NOT NULL,
      recipe_id TEXT NOT NULL,
      recipe_name TEXT NOT NULL,
      servings INTEGER NOT NULL DEFAULT 4,
      per_serving_cost_rs REAL,
      locked INTEGER NOT NULL DEFAULT 0,
      UNIQUE(meal_plan_id, day_index, slot)
    );

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price_pkr INTEGER NOT NULL DEFAULT 0,
      interval TEXT NOT NULL DEFAULT 'month',
      daily_ai_limit INTEGER,
      weekly_plan_limit INTEGER,
      max_profiles INTEGER NOT NULL DEFAULT 1,
      can_export_shopping_list INTEGER NOT NULL DEFAULT 0,
      features_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES plans(id),
      status TEXT NOT NULL DEFAULT 'active',
      provider TEXT NOT NULL DEFAULT 'free',
      provider_ref TEXT NOT NULL DEFAULT '',
      current_period_start TEXT NOT NULL DEFAULT (datetime('now')),
      current_period_end TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS usage_counters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      metric TEXT NOT NULL,
      period_key TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, metric, period_key)
    );

    CREATE TABLE IF NOT EXISTS family_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      diet TEXT NOT NULL DEFAULT 'Any Diet',
      allergies_json TEXT NOT NULL DEFAULT '[]',
      spice_level TEXT NOT NULL DEFAULT 'Medium',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      industry TEXT NOT NULL DEFAULT 'recipes',
      plan_id TEXT NOT NULL DEFAULT 'starter',
      status TEXT NOT NULL DEFAULT 'active',
      allowed_domains_json TEXT NOT NULL DEFAULT '[]',
      fallback_to_public INTEGER NOT NULL DEFAULT 1,
      widget_key TEXT NOT NULL UNIQUE,
      widget_config_json TEXT NOT NULL DEFAULT '{"primaryColor":"#10b981","logoUrl":"","language":"en","category":"recipes","title":"Pasand Assistant"}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS org_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN ('owner', 'admin', 'viewer')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(org_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'revoked')),
      last_used_at TEXT,
      revoked_at TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      api_key_id INTEGER REFERENCES api_keys(id) ON DELETE SET NULL,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'POST',
      status_code INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      request_id TEXT NOT NULL DEFAULT '',
      period_month TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS org_catalog_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      external_id TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'recipes',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_pkr REAL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      embedding_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recipe_translations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('en', 'ur', 'hinglish')),
      steps_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(recipe_id, language)
    );

    CREATE TABLE IF NOT EXISTS shared_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('recipes', 'fashion', 'travel')),
      title TEXT NOT NULL,
      item_json TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shared_items_token ON shared_items(token);

    CREATE TABLE IF NOT EXISTS referral_codes (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'qualified', 'rewarded')),
      signup_ip TEXT NOT NULL DEFAULT '',
      reward_days INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      qualified_at TEXT,
      rewarded_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_grocery_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      city TEXT NOT NULL DEFAULT 'Lahore',
      preferred_stores_json TEXT NOT NULL DEFAULT '[]',
      kiryana_name TEXT NOT NULL DEFAULT '',
      kiryana_whatsapp TEXT NOT NULL DEFAULT '',
      analytics_opt_out INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS outbound_clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      store_id TEXT NOT NULL,
      item_name_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_outbound_clicks_user ON outbound_clicks(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS travel_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      agency_id TEXT NOT NULL,
      itinerary_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL,
      consent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_travel_leads_user ON travel_leads(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_travel_leads_agency ON travel_leads(agency_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS travel_notify_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      region TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migration for existing DBs that created shopping_list without category
  const cols = db.prepare('PRAGMA table_info(shopping_list)').all();
  if (!cols.some((c) => c.name === 'category')) {
    db.exec("ALTER TABLE shopping_list ADD COLUMN category TEXT NOT NULL DEFAULT 'pantry'");
  }

  // Safe migration for users.role (user | super_admin)
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (!userCols.some((c) => c.name === 'role')) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  }

  // Safe migration for preferences.fashion_gender (female | male | both)
  const prefCols = db.prepare('PRAGMA table_info(preferences)').all();
  if (!prefCols.some((c) => c.name === 'fashion_gender')) {
    db.exec("ALTER TABLE preferences ADD COLUMN fashion_gender TEXT NOT NULL DEFAULT 'both'");
  }
  if (!prefCols.some((c) => c.name === 'fashion_preferred_brands')) {
    db.exec("ALTER TABLE preferences ADD COLUMN fashion_preferred_brands TEXT NOT NULL DEFAULT '[]'");
  }

  // Safe migration for recipes.course and recipes.data_status
  const recipeCols = db.prepare('PRAGMA table_info(recipes)').all();
  if (!recipeCols.some((c) => c.name === 'course')) {
    db.exec("ALTER TABLE recipes ADD COLUMN course TEXT NOT NULL DEFAULT 'main'");
  }
  if (!recipeCols.some((c) => c.name === 'data_status')) {
    db.exec("ALTER TABLE recipes ADD COLUMN data_status TEXT NOT NULL DEFAULT 'verified'");
  }
}

export function seedRecipesIfNeeded(db, recipesPath = RECIPES_PATH) {
  if (!fs.existsSync(recipesPath)) return 0;
  const raw = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM recipes').get();
  if (countRow && countRow.cnt >= raw.length) return countRow.cnt;

  const enriched = enrichRecipes(raw);

  const insert = db.prepare(`
    INSERT OR REPLACE INTO recipes (
      id, recipe_name, category, cuisine, region, servings,
      preparation_time, cooking_time, total_minutes, diet,
      spice_level, difficulty, main_protein, is_no_cook,
      allergens_json, ingredients_json, instructions_json,
      serving_suggestions_json, tags_json, source, course, data_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const r of enriched) {
      insert.run(
        r.id,
        r.recipe_name,
        r.category,
        r.cuisine,
        r.region || 'Pan-Pakistani',
        Number(r.servings) || 4,
        r.preparation_time,
        r.cooking_time,
        Number(r.totalMinutes) || 0,
        r.diet,
        r.spiceLevel || 'Medium',
        r.difficulty || 'Medium',
        r.mainProtein || '',
        r.isNoCook ? 1 : 0,
        JSON.stringify(r.allergens || []),
        JSON.stringify(r.ingredients || []),
        JSON.stringify(r.instructions || []),
        JSON.stringify(r.serving_suggestions || []),
        JSON.stringify(r.tags || []),
        r.source || null,
        r.course || 'main',
        r.dataStatus || 'verified'
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return enriched.length;
}

export function seedDemoUserIfNeeded(db) {
  const newEmail = 'demo@pasand.ai';
  const hash = bcrypt.hashSync('Pasand123!', 10);

  const existingNew = db.prepare('SELECT id, role FROM users WHERE email = ?').get(newEmail);
  if (existingNew) {
    if (existingNew.role !== 'super_admin') {
      db.prepare("UPDATE users SET role = 'super_admin' WHERE id = ?").run(existingNew.id);
    }
    return existingNew.id;
  }

  const existingOld = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@pakrecommend.pk');
  if (existingOld) {
    db.prepare("UPDATE users SET email = ?, password_hash = ?, role = 'super_admin' WHERE id = ?").run(
      newEmail,
      hash,
      existingOld.id
    );
    return existingOld.id;
  }

  const info = db.prepare(`
    INSERT INTO users (email, name, password_hash, onboarding_completed, role)
    VALUES (?, ?, ?, 1, 'super_admin')
  `).run(newEmail, 'Demo User', hash);

  const userId = Number(info.lastInsertRowid);
  db.prepare(`INSERT OR IGNORE INTO preferences (user_id) VALUES (?)`).run(userId);
  return userId;
}

export function seedPlansIfNeeded(db) {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO plans (
      id, name, price_pkr, interval, daily_ai_limit, weekly_plan_limit,
      max_profiles, can_export_shopping_list, features_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insert.run(
    'free',
    'Free',
    0,
    'month',
    10,
    1,
    1,
    0,
    JSON.stringify([
      '10 AI recommendations per day',
      '1 weekly meal plan per week',
      '1 user taste profile',
      'Multilingual AI assistant',
    ])
  );

  insert.run(
    'premium',
    'Premium',
    999,
    'month',
    null,
    null,
    4,
    1,
    JSON.stringify([
      'Unlimited AI recommendations',
      'Unlimited weekly meal plans & occasion modes',
      'Smart shopping list export, print & WhatsApp share',
      'Up to 4 family profiles with separate allergies',
    ])
  );
}

export function initDb(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  runMigrations(db);
  seedPlansIfNeeded(db);
  seedRecipesIfNeeded(db);
  seedDemoUserIfNeeded(db);
  return db;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = initDb();
  }
  return dbInstance;
}

export function setDbForTesting(db) {
  dbInstance = db;
}
