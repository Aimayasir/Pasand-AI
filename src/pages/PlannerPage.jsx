import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Lock,
  Unlock,
  RefreshCw,
  Trash2,
  ShoppingCart,
  Printer,
  Play,
  Share2,
  Sparkles,
  Loader2,
  AlertCircle,
  Crown,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const OCCASION_MODES = [
  { id: 'normal', label: 'Normal', desc: 'Breakfast, Lunch & Dinner' },
  { id: 'ramadan', label: 'Ramadan', desc: 'Sehri & Iftar slots' },
  { id: 'eid', label: 'Eid', desc: 'Festive biryani, korma & desserts' },
  { id: 'guests', label: 'Guests Coming', desc: 'Bigger servings & crowd-pleasers' },
];

export default function PlannerPage() {
  const { success, error, info } = useToast();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const [occasionMode, setOccasionMode] = useState('normal');
  const [familySize, setFamilySize] = useState(4);
  const [dailyBudgetRs, setDailyBudgetRs] = useState('');
  const [upgradeNotice, setUpgradeNotice] = useState('');

  // Merged smart shopping list preview
  const [mergedShopping, setMergedShopping] = useState(null);
  const [mergingList, setMergingList] = useState(false);

  const loadPlan = async () => {
    try {
      const data = await apiRequest('/api/planner');
      if (data?.plan) {
        setPlan(data.plan);
        setOccasionMode(data.plan.occasionMode || 'normal');
        setFamilySize(data.plan.familySize || 4);
        if (data.plan.dailyBudgetRs) setDailyBudgetRs(String(data.plan.dailyBudgetRs));
      }
    } catch (err) {
      error(err.message || 'Could not load meal planner.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPlan();
  }, []);

  const handleGenerate = async (keepLocked = true) => {
    setGenerating(true);
    setUpgradeNotice('');
    try {
      const data = await apiRequest('/api/planner/generate', {
        method: 'POST',
        body: JSON.stringify({
          occasionMode,
          familySize: Number(familySize) || 4,
          dailyBudgetRs: dailyBudgetRs ? Number(dailyBudgetRs) : null,
          keepLocked,
        }),
      });
      setPlan(data.plan);
      setMergedShopping(null);
      success('Weekly meal plan generated!');
    } catch (err) {
      if (err.status === 402 || err.status === 403 || err.data?.upgradeRequired) {
        setUpgradeNotice(err.message);
      }
      error(err.message || 'Could not generate meal plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSlotAction = async (itemId, action) => {
    if (!plan) return;
    try {
      const data = await apiRequest(`/api/planner/${plan.id}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      setPlan(data.plan);
      if (action === 'swap') success('Swapped with next best recipe match!');
    } catch (err) {
      error(err.message || 'Could not update slot.');
    }
  };

  const handleRemoveSlot = async (itemId) => {
    if (!plan) return;
    try {
      const data = await apiRequest(`/api/planner/${plan.id}/items/${itemId}`, {
        method: 'DELETE',
      });
      setPlan(data.plan);
      info('Removed meal from slot.');
    } catch (err) {
      error(err.message || 'Could not remove slot.');
    }
  };

  const handleGenerateShoppingList = async () => {
    if (!plan) return;
    setMergingList(true);
    try {
      const data = await apiRequest(`/api/planner/${plan.id}/shopping-list`, {
        method: 'POST',
        body: JSON.stringify({ saveToList: true }),
      });
      setMergedShopping(data);
      success(`Merged ${data.items?.length || 0} ingredients and added to your Shopping List!`);
    } catch (err) {
      error(err.message || 'Failed to generate shopping list.');
    } finally {
      setMergingList(false);
    }
  };

  const handleShareWhatsApp = async () => {
    if (!plan) return;
    try {
      const data = await apiRequest(`/api/planner/${plan.id}/export`, {
        method: 'POST',
      });
      if (data?.whatsappUrl) {
        window.open(data.whatsappUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      if (err.status === 403 || err.data?.upgradeRequired) {
        setUpgradeNotice(err.message);
      }
      error(err.message || 'WhatsApp export requires Premium.');
    }
  };

  const slots = plan?.occasionMode === 'ramadan' ? ['sehri', 'iftar'] : ['breakfast', 'lunch', 'dinner'];

  // Group merged shopping items by category
  const groupedShopping = (mergedShopping?.items || []).reduce((acc, item) => {
    const cat = item.category || 'pantry';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <CalendarDays className="w-6 h-6 text-emerald-600" />
            Weekly Meal Planner
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            7-day Pakistani meal schedule powered by deterministic scoring — zero AI quota wasted per slot.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => handleGenerate(true)}
            disabled={generating}
            className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-md shadow-emerald-600/20 disabled:opacity-50 flex items-center gap-2"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{plan ? 'Regenerate (Keep Locked)' : 'Generate 7-Day Plan'}</span>
          </button>
        </div>
      </div>

      {/* Upgrade Alert Banner */}
      {upgradeNotice && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Crown className="w-5 h-5 text-amber-600 shrink-0" />
            <span>{upgradeNotice}</span>
          </div>
          <Link
            to="/pricing"
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 text-center"
          >
            Upgrade to Premium
          </Link>
        </div>
      )}

      {/* Controls: Occasion Mode, Family Size, Daily Budget */}
      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {OCCASION_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setOccasionMode(m.id)}
              className={`p-3 rounded-2xl border text-left transition-all ${
                occasionMode === m.id
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-100'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
              }`}
            >
              <div className="font-bold text-xs">{m.label}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1">
              Family Size (Servings)
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={familySize}
              onChange={(e) => setFamilySize(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1">
              Optional Daily Budget Cap (PKR per serving)
            </label>
            <input
              type="number"
              min={0}
              placeholder="e.g. 500 (leave blank for no cap)"
              value={dailyBudgetRs}
              onChange={(e) => setDailyBudgetRs(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            />
          </div>
        </div>
      </div>

      {plan?.note && (
        <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex items-center gap-2 text-xs text-blue-800 dark:text-blue-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{plan.note}</span>
        </div>
      )}

      {/* 7-Day Grid */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading your meal plan...</p>
        </div>
      ) : plan && plan.items?.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Mode: <strong className="capitalize text-slate-800 dark:text-slate-200">{plan.occasionMode}</strong> •
              Servings: <strong className="text-slate-800 dark:text-slate-200">{plan.familySize}</strong>
            </div>
            <button
              onClick={handleGenerateShoppingList}
              disabled={mergingList}
              className="py-2 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-2 shadow-sm disabled:opacity-50"
            >
              {mergingList ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
              <span>Generate Smart Shopping List</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {DAYS.map((dayName, dayIdx) => {
              const dayItems = plan.items.filter((it) => it.dayIndex === dayIdx);
              return (
                <div
                  key={dayName}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-xs"
                >
                  <div className="font-bold text-sm text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                    {dayName}
                  </div>
                  <div className="space-y-2.5">
                    {slots.map((slotName) => {
                      const slotItem = dayItems.find((it) => it.slot === slotName);
                      return (
                        <div
                          key={slotName}
                          className={`p-3 rounded-xl border text-xs ${
                            slotItem?.locked
                              ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30'
                              : 'border-slate-200/70 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                              {slotName}
                            </span>
                            {slotItem && (
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() =>
                                    handleSlotAction(slotItem.id, slotItem.locked ? 'unlock' : 'lock')
                                  }
                                  title={slotItem.locked ? 'Unlock' : 'Lock'}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                                >
                                  {slotItem.locked ? (
                                    <Lock className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Unlock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  onClick={() => handleSlotAction(slotItem.id, 'swap')}
                                  title="Swap with next best match"
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleRemoveSlot(slotItem.id)}
                                  title="Remove"
                                  className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                          {slotItem ? (
                            <>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {slotItem.recipeName}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center justify-between gap-2">
                                <span>
                                  {slotItem.servings} servings
                                  {slotItem.perServingCostRs !== null && slotItem.perServingCostRs !== undefined
                                    ? ` • ~Rs. ${Math.round(slotItem.perServingCostRs)}/serving`
                                    : ''}
                                </span>
                                {slotItem.recipeId && (
                                  <Link
                                    to={`/cook/${encodeURIComponent(slotItem.recipeId)}`}
                                    className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold"
                                  >
                                    <Play className="w-3 h-3" />
                                    Cook
                                  </Link>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="text-slate-400 italic">Empty slot</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <CalendarDays className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">No meal plan yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Select an occasion mode above and click &ldquo;Generate 7-Day Plan&rdquo; to build a personalized week.
          </p>
        </div>
      )}

      {/* Smart Shopping List Preview */}
      {mergedShopping && (
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4 print:shadow-none">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                Smart Merged Shopping List
              </h3>
              <p className="text-xs text-slate-500">
                Estimated Total: <strong>{mergedShopping.costLabel}</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2 print:hidden">
              <button
                onClick={() => window.print()}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              <button
                onClick={handleShareWhatsApp}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" /> Share on WhatsApp
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(groupedShopping).map(([cat, list]) => (
              <div
                key={cat}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60"
              >
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">
                  {cat}
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {list.map((it, idx) => (
                    <li key={idx} className="flex justify-between gap-2">
                      <span>{it.name}</span>
                      <span className="font-semibold text-slate-900 dark:text-white shrink-0">
                        {it.quantity}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
