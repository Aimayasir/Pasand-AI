import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { History as HistoryIcon, RotateCcw, UtensilsCrossed, Shirt, Compass, Loader2, Play } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';

export default function HistoryPage() {
  const [historyItems, setHistoryItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [genderFilter, setGenderFilter] = useState('all');
  const navigate = useNavigate();
  const { info, error } = useToast();

  const loadHistory = async () => {
    try {
      const data = await apiRequest('/api/history');
      setHistoryItems(Array.isArray(data) ? data : data?.history || []);
    } catch (err) {
      error(err.message || 'Could not load recommendation history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleRegenerate = (item) => {
    info(`Re-opening ${item.category} recommendation...`);
    navigate(`/${item.category}`, {
      state: {
        reRunPrompt: item.freeText || item.prompt_text || '',
        reRunPrefs: item.preferences || item.preferences_snapshot,
        initialResults: Array.isArray(item.recommendations) ? item.recommendations : [],
      },
    });
  };

  const filtered = historyItems.filter((item) => {
    const matchCat = selectedCategory === 'all' || item.category === selectedCategory;
    if (!matchCat) return false;
    if (genderFilter === 'all') return true;
    if (item.category !== 'fashion') return false;
    const prefGender = item.preferences?.fashionGender || '';
    const recGenders = Array.isArray(item.recommendations)
      ? item.recommendations.map((r) => r?.gender).filter(Boolean)
      : [];
    return prefGender === genderFilter || recGenders.includes(genderFilter);
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
          <HistoryIcon className="w-6 h-6 text-slate-600 dark:text-slate-300" />
          Recommendation History
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Every query and recommendation generated for your profile.
        </p>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-full sm:w-auto self-start">
          {['all', 'recipes', 'fashion', 'travel'].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${
                selectedCategory === cat
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {(selectedCategory === 'all' || selectedCategory === 'fashion') && (
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            aria-label="Filter fashion history by gender"
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
          >
            <option value="all">All Genders</option>
            <option value="female">Women (خواتین)</option>
            <option value="male">Men (مرد)</option>
            <option value="both">Both (دونوں)</option>
          </select>
        )}
      </div>

      {/* History Items Feed */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-500">Loading your history log...</p>
        </div>
      ) : filtered.length > 0 ? (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-in"
            >
              <div className="flex items-start gap-3 min-w-0">
                {item.category === 'recipes' && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400 shrink-0">
                    <UtensilsCrossed className="w-4 h-4" />
                  </div>
                )}
                {item.category === 'fashion' && (
                  <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400 shrink-0">
                    <Shirt className="w-4 h-4" />
                  </div>
                )}
                {item.category === 'travel' && (
                  <div className="p-2.5 rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-400 shrink-0">
                    <Compass className="w-4 h-4" />
                  </div>
                )}

                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {item.title || item.recommendations?.[0]?.title || `${item.category} recommendation`}
                  </h3>
                  {(item.freeText || item.prompt_text) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic truncate mt-0.5">
                      &ldquo;{item.freeText || item.prompt_text}&rdquo;
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                    <span className="capitalize font-medium text-slate-600 dark:text-slate-300">
                      {item.category}
                    </span>
                    {item.category === 'fashion' && (item.preferences?.fashionGender || item.recommendations?.[0]?.gender) && (
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 text-[10px] font-semibold">
                        {(() => {
                          const g = item.preferences?.fashionGender || item.recommendations?.[0]?.gender;
                          return g === 'female' ? 'Women · خواتین' : g === 'male' ? 'Men · مرد' : 'Both · دونوں';
                        })()}
                      </span>
                    )}
                    <span>•</span>
                    <span>{new Date(item.createdAt || item.created_at).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                {item.category === 'recipes' && item.recommendations?.[0] && (
                  <button
                    type="button"
                    onClick={() => {
                      const rec = item.recommendations[0];
                      const rid = rec.sourceRecipeId || rec.id || rec.title;
                      navigate(`/cook/${encodeURIComponent(rid)}`, { state: { recipe: rec } });
                    }}
                    className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start Cooking
                  </button>
                )}
                <button
                  onClick={() => handleRegenerate(item)}
                  className="py-2 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Regenerate
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <HistoryIcon className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">No history yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Recommendations you generate will be recorded here so you can revisit them anytime.
          </p>
        </div>
      )}
    </div>
  );
}
