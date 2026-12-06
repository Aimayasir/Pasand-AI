import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Plus,
  Trash2,
  Check,
  Loader2,
  Printer,
  Share2,
  ExternalLink,
  Copy,
  MessageCircle,
  Store,
  X,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';
import {
  buildStoreSearchUrlClient,
  formatKiryanaMessage,
  formatWhatsappPhone,
} from '../utils/groceryHelpers';

export default function ShoppingListPage() {
  const [items, setItems] = useState([]);
  const [estimate, setEstimate] = useState(null);
  const [stores, setStores] = useState([]);
  const [settings, setSettings] = useState({
    city: 'Lahore',
    preferredStores: [],
    kiryanaName: '',
    kiryanaWhatsapp: '',
  });
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [loading, setLoading] = useState(true);

  // Kiryana WhatsApp modal
  const [kiryanaOpen, setKiryanaOpen] = useState(false);
  const [kiryanaLang, setKiryanaLang] = useState('en');
  const [kiryanaText, setKiryanaText] = useState('');

  const { success, error } = useToast();

  const loadListAndStores = async () => {
    try {
      const [listRes, storesRes] = await Promise.all([
        apiRequest('/api/shopping-list'),
        apiRequest('/api/shopping-list/stores'),
      ]);
      setItems(Array.isArray(listRes) ? listRes : listRes?.items || []);
      setEstimate(listRes?.estimate || null);
      const stList = storesRes?.stores || [];
      setStores(stList);
      if (storesRes?.settings) setSettings(storesRes.settings);
      const prefFirst = storesRes?.settings?.preferredStores?.[0];
      setSelectedStoreId(prefFirst || stList[0]?.id || '');
    } catch (err) {
      error(err.message || 'Could not load shopping list.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadListAndStores();
  }, []);

  const handleAddItem = async (e) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    try {
      const res = await apiRequest('/api/shopping-list', {
        method: 'POST',
        body: JSON.stringify({
          recipeTitle: 'Manual',
          items: [{ name: newItemName.trim(), quantity: '' }],
        }),
      });
      setItems(Array.isArray(res) ? res : res?.items || []);
      setEstimate(res?.estimate || null);
      setNewItemName('');
      success('Item added to shopping list!');
    } catch (err) {
      error(err.message || 'Failed to add item.');
    }
  };

  const handleToggle = async (item) => {
    const newChecked = !item.checked;
    try {
      const res = await apiRequest(`/api/shopping-list/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ checked: newChecked }),
      });
      setItems(Array.isArray(res?.items) ? res.items : items);
      setEstimate(res?.estimate || null);
    } catch (err) {
      error(err.message || 'Could not update item.');
    }
  };

  const handleDelete = async (id) => {
    try {
      const res = await apiRequest(`/api/shopping-list/${id}`, { method: 'DELETE' });
      setItems(Array.isArray(res?.items) ? res.items : items.filter((i) => i.id !== id));
      setEstimate(res?.estimate || null);
    } catch (err) {
      error(err.message || 'Failed to delete item.');
    }
  };

  const handleClearCompleted = async () => {
    try {
      const res = await apiRequest('/api/shopping-list', { method: 'DELETE' });
      setItems(Array.isArray(res?.items) ? res.items : items.filter((i) => !i.checked));
      setEstimate(res?.estimate || null);
      success('Cleared completed items!');
    } catch (err) {
      error(err.message || 'Failed to clear completed items.');
    }
  };

  const safeItems = Array.isArray(items) ? items : [];
  const completedCount = safeItems.filter((i) => i.checked).length;
  const activeItems = safeItems.filter((i) => !i.checked);

  const sortedStores = [...stores].sort((a, b) => {
    const aPref = settings.preferredStores?.includes(a.id) ? 0 : 1;
    const bPref = settings.preferredStores?.includes(b.id) ? 0 : 1;
    return aPref - bPref;
  });

  const handleBuyItemAtStore = (item, storeId) => {
    const store = stores.find((s) => s.id === storeId);
    if (!store) return;
    const { url } = buildStoreSearchUrlClient(store, item.itemName || item.item_name);
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    apiRequest('/api/shopping-list/clicks', {
      method: 'POST',
      body: JSON.stringify({ storeId: store.id, itemName: item.itemName || item.item_name }),
    }).catch(() => {});
  };

  const handleCopyAndOpenStore = async (openWebsite = false) => {
    const text = activeItems
      .map((i) => `- ${i.buyingUnit || i.quantity ? `${i.buyingUnit || i.quantity} ` : ''}${i.itemName || i.item_name}`)
      .join('\n');
    await navigator.clipboard.writeText(text);
    success('List copied! Paste your list in the store app.');
    if (openWebsite) {
      const st = stores.find((s) => s.id === selectedStoreId) || stores[0];
      if (st?.websiteUrl) {
        window.open(st.websiteUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const openKiryanaModal = (lang = 'en') => {
    setKiryanaLang(lang);
    setKiryanaText(
      formatKiryanaMessage(safeItems, {
        shopName: settings.kiryanaName,
        language: lang,
        city: settings.city,
      })
    );
    setKiryanaOpen(true);
  };

  const waPhone = formatWhatsappPhone(settings.kiryanaWhatsapp);
  const kiryanaWaHref = `https://wa.me/${waPhone}?text=${encodeURIComponent(kiryanaText)}`;
  const hasAnyAffiliate = sortedStores.some((s) => Boolean(s.affiliateUrlTemplate));

  return (
    <div className="space-y-6 pb-12 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShoppingBag className="w-6 h-6 text-emerald-600" />
            Recipe Shopping List
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Showing stores in <strong>{settings.city}</strong>.
            {estimate?.estimatedCostRs != null && (
              <span className="ml-2 font-semibold text-emerald-700 dark:text-emerald-400">
                Estimated total: Rs. {Math.round(estimate.estimatedCostRs).toLocaleString()}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          {safeItems.length > 0 && (
            <>
              <button
                onClick={() => window.print()}
                className="py-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              <button
                type="button"
                onClick={() => openKiryanaModal('en')}
                className="py-1.5 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Send to my kiryana
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `*Pasand AI Shopping List*\n` +
                    activeItems
                      .map((i) => `- ${i.buyingUnit || i.quantity ? `${i.buyingUnit || i.quantity} ` : ''}${i.itemName || i.item_name}`)
                      .join('\n')
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" /> WhatsApp
              </a>
            </>
          )}
          {completedCount > 0 && (
            <button
              onClick={handleClearCompleted}
              className="py-1.5 px-3 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
            >
              Clear {completedCount} completed
            </button>
          )}
        </div>
      </div>

      {/* Bulk Store Actions */}
      {safeItems.length > 0 && sortedStores.length > 0 && (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <Store className="w-4 h-4 text-emerald-600" />
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              aria-label="Select grocery store"
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
            >
              {sortedStores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.type})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleCopyAndOpenStore(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Copy className="w-3.5 h-3.5" /> Copy list
            </button>
            <button
              type="button"
              onClick={() => handleCopyAndOpenStore(true)}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open store
            </button>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Paste your list in the store app.
            {hasAnyAffiliate && <span className="ml-2 font-semibold text-amber-600">Affiliate link</span>}
          </div>
        </div>
      )}

      {/* Add Custom Item */}
      <form onSubmit={handleAddItem} className="flex gap-2 print:hidden">
        <input
          type="text"
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          placeholder="Add pantry item (e.g., 1 kg basmati rice, cardamom)..."
          className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
        />
        <button
          type="submit"
          className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs sm:text-sm flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </form>

      {/* Items List */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-500">Loading shopping list...</p>
        </div>
      ) : safeItems.length > 0 ? (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {safeItems.map((item) => (
            <div
              key={item.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                item.checked ? 'bg-slate-50/60 dark:bg-slate-800/20' : ''
              }`}
            >
              <div
                onClick={() => handleToggle(item)}
                className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                    item.checked
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-600 hover:border-emerald-500'
                  }`}
                >
                  {item.checked ? <Check className="w-3.5 h-3.5" /> : null}
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs sm:text-sm font-medium truncate ${
                      item.checked
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {item.quantity ? `${item.quantity} ` : ''}
                    {item.itemName || item.item_name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    {item.buyingUnit && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Buy: {item.buyingUnit}
                      </span>
                    )}
                    {item.category && (
                      <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {item.category}
                      </span>
                    )}
                    {(item.recipeTitle || item.recipe_title) && (
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate">
                        From: {item.recipeTitle || item.recipe_title}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 print:hidden">
                {sortedStores.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handleBuyItemAtStore(item, e.target.value);
                        e.target.value = '';
                      }
                    }}
                    aria-label={`Buy ${item.itemName || item.item_name} at store`}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
                  >
                    <option value="">Buy at...</option>
                    {sortedStores.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                        {st.affiliateUrlTemplate ? ' (Affiliate)' : ''}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  onClick={() => handleDelete(item.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  title="Delete item"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <ShoppingBag className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">Shopping list empty</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Browse recipes and click the &ldquo;+&rdquo; button next to any ingredient to automatically add it to this list.
          </p>
        </div>
      )}

      {/* Kiryana WhatsApp Order Modal */}
      {kiryanaOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Send to My Kiryana</h3>
              <button
                type="button"
                onClick={() => setKiryanaOpen(false)}
                aria-label="Close kiryana modal"
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2">
              {[
                { id: 'en', label: 'English' },
                { id: 'hinglish', label: 'Roman Urdu' },
                { id: 'ur', label: 'اردو' },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => openKiryanaModal(l.id)}
                  className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold border ${
                    kiryanaLang === l.id
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <textarea
              rows={8}
              dir={kiryanaLang === 'ur' ? 'rtl' : 'ltr'}
              value={kiryanaText}
              onChange={(e) => setKiryanaText(e.target.value)}
              className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {settings.kiryanaWhatsapp
                  ? `Sending to: ${settings.kiryanaName || 'Kiryana'} (${settings.kiryanaWhatsapp})`
                  : 'Tip: Save your kiryana WhatsApp number in Profile & Settings.'}
              </span>
              <a
                href={kiryanaWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                Open WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
