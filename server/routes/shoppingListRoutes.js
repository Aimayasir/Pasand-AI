import express from 'express';
import { z } from 'zod';
import {
  addShoppingItems,
  clearCheckedShoppingItems,
  listShoppingItems,
  removeShoppingItem,
  toggleShoppingItem,
} from '../models/shoppingListModel.js';
import {
  computeShoppingListEstimate,
  convertToBuyingUnit,
  filterStoresByCity,
  getUserGrocerySettings,
  isValidWhatsappPhone,
  loadGroceryStores,
  recordOutboundClick,
  updateUserGrocerySettings,
} from '../services/groceryService.js';

const settingsSchema = z.object({
  city: z.string().trim().min(1).max(60).optional(),
  preferredStores: z.array(z.string().trim().max(40)).max(12).optional(),
  kiryanaName: z.string().trim().max(80).optional(),
  kiryanaWhatsapp: z
    .string()
    .trim()
    .max(24)
    .refine((val) => isValidWhatsappPhone(val), {
      message: 'Please enter a valid Pakistani (03XX / +923XX) or international WhatsApp number.',
    })
    .optional(),
  analyticsOptOut: z.boolean().optional(),
});

const clickSchema = z.object({
  storeId: z.string().trim().min(1).max(40),
  itemName: z.string().trim().max(120).optional(),
});

function enrichItemsWithBuyingUnits(items = []) {
  return (items || []).map((it) => ({
    ...it,
    buyingUnit: convertToBuyingUnit(it.itemName, it.quantity),
  }));
}

export function createShoppingListRouter({ getDb, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const db = getDb();
    const raw = listShoppingItems(db, req.user.id);
    const items = enrichItemsWithBuyingUnits(raw);
    const estimate = computeShoppingListEstimate(raw);
    return res.json({ items, estimate });
  });

  router.get('/stores', (req, res) => {
    const db = getDb();
    const settings = getUserGrocerySettings(db, req.user.id);
    const allStores = loadGroceryStores();
    const city = req.query?.city !== undefined ? String(req.query.city) : settings.city;
    const stores = filterStoresByCity(allStores, city);
    return res.json({ stores, settings });
  });

  router.put('/settings', (req, res) => {
    const parsed = settingsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid grocery settings.',
      });
    }
    const db = getDb();
    const settings = updateUserGrocerySettings(db, req.user.id, parsed.data);
    const stores = filterStoresByCity(loadGroceryStores(), settings.city);
    return res.json({ settings, stores });
  });

  router.post('/clicks', (req, res) => {
    const parsed = clickSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid outbound click payload.' });
    }
    const db = getDb();
    const result = recordOutboundClick(db, req.user.id, parsed.data);
    return res.json(result);
  });

  router.post('/', (req, res) => {
    const { recipeTitle = '', items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one ingredient item is required.' });
    }
    const db = getDb();
    const updated = addShoppingItems(db, req.user.id, { recipeTitle, items });
    return res.status(201).json({
      items: enrichItemsWithBuyingUnits(updated),
      estimate: computeShoppingListEstimate(updated),
    });
  });

  router.patch('/:id', (req, res) => {
    const db = getDb();
    const updated = toggleShoppingItem(db, req.user.id, req.params.id, Boolean(req.body?.checked));
    return res.json({
      items: enrichItemsWithBuyingUnits(updated),
      estimate: computeShoppingListEstimate(updated),
    });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb();
    const updated = removeShoppingItem(db, req.user.id, req.params.id);
    return res.json({
      items: enrichItemsWithBuyingUnits(updated),
      estimate: computeShoppingListEstimate(updated),
    });
  });

  router.delete('/', (req, res) => {
    const db = getDb();
    const updated = clearCheckedShoppingItems(db, req.user.id);
    return res.json({
      items: enrichItemsWithBuyingUnits(updated),
      estimate: computeShoppingListEstimate(updated),
    });
  });

  return router;
}
