import React, { useState, useEffect } from 'react';
import {
  Compass,
  Sparkles,
  Bookmark,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Wallet,
  SunMedium,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function TravelPage() {
  const { preferences } = useAuth();
  const { success, error, info } = useToast();

  const [region, setRegion] = useState('Hunza & Gilgit-Baltistan');
  const [duration, setDuration] = useState('5 Days');
  const [budgetTier, setBudgetTier] = useState('Moderate');
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [recommendations, setRecommendations] = useState([]);

  // Favorites & Feedback
  const [favoritedTitles, setFavoritedTitles] = useState(new Set());
  const [feedbackMap, setFeedbackMap] = useState({});

  useEffect(() => {
    if (preferences?.travel?.budget) {
      setBudgetTier(preferences.travel.budget);
    }
    apiRequest('/api/favorites?category=travel')
      .then((res) => {
        const favs = Array.isArray(res) ? res : res?.favorites || [];
        setFavoritedTitles(new Set(favs.map((f) => f.title)));
      })
      .catch(() => {});
  }, [preferences]);

  const handleGenerate = async (e) => {
    e?.preventDefault();
    setGenerating(true);
    try {
      const res = await apiRequest('/api/recommend', {
        method: 'POST',
        body: JSON.stringify({
          category: 'travel',
          userPreferences: {
            destination: region,
            tripLength: duration,
            budget: budgetTier,
            interests: preferences?.travel?.interests,
            text: notes || undefined,
          },
        }),
      });

      const rec = res.recommendation;
      setRecommendations(Array.isArray(rec) ? rec : [rec]);
      success('Created bespoke Pakistan travel itinerary!');
    } catch (err) {
      error(err.message || 'Failed to generate travel plan.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleFavorite = async (rec) => {
    const title = rec.title || rec.destination;
    const isFav = favoritedTitles.has(title);

    try {
      if (isFav) {
        const res = await apiRequest('/api/favorites?category=travel');
        const favs = Array.isArray(res) ? res : res?.favorites || [];
        const match = favs.find((f) => f.title === title);
        if (match) {
          await apiRequest(`/api/favorites/${match.id}`, { method: 'DELETE' });
        }
        setFavoritedTitles((prev) => {
          const next = new Set(prev);
          next.delete(title);
          return next;
        });
        info(`Removed "${title}" from favorites.`);
      } else {
        await apiRequest('/api/favorites', {
          method: 'POST',
          body: JSON.stringify({
            category: 'travel',
            title,
            data: rec,
          }),
        });
        setFavoritedTitles((prev) => new Set(prev).add(title));
        success(`Saved "${title}" to your favorites!`);
      }
    } catch (err) {
      error(err.message || 'Could not update favorites.');
    }
  };

  const handleFeedback = async (rec, rating) => {
    const title = rec.title || rec.destination;
    try {
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category: 'travel',
          item_title: title,
          rating,
          metadata: { region, duration, budgetTier },
        }),
      });
      setFeedbackMap((prev) => ({ ...prev, [title]: rating }));
      success(`Thanks! We'll use your ${rating} to refine future journeys.`);
    } catch (err) {
      error(err.message || 'Feedback could not be recorded.');
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
          <Compass className="w-6 h-6 text-teal-600" />
          Pakistan Travel & Expeditions
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Discover breathtaking mountains, ancient Silk Road forts, and pristine beaches across Pakistan.
        </p>
      </div>

      {/* Generator Form */}
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Destination / Region
            </label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            >
              <option value="Hunza & Gilgit-Baltistan">Hunza & Passu Cones (Gilgit-Baltistan)</option>
              <option value="Skardu & Deosai Plains">Skardu & Deosai Plains (Roof of the World)</option>
              <option value="Swat & Kalam Valley">Swat Valley & Kalam (Switzerland of East)</option>
              <option value="Lahore Walled City">Lahore Heritage & Food Trail</option>
              <option value="Makran Coastal Highway & Gwadar">Makran Coastal Highway & Kund Malir</option>
              <option value="Islamabad & Margalla Hills">Islamabad Margalla Hills & Taxila</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Trip Duration
            </label>
            <select
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            >
              <option value="Weekend (2-3 Days)">Weekend (2-3 Days)</option>
              <option value="5 Days">5 Days (Balanced Itinerary)</option>
              <option value="7-8 Days">7-8 Days (Full Expedition)</option>
              <option value="10+ Days">10+ Days (Grand Tour)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Budget Tier
            </label>
            <select
              value={budgetTier}
              onChange={(e) => setBudgetTier(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            >
              <option value="Backpacker / Economy">Backpacker / Economy</option>
              <option value="Moderate">Moderate (Comfortable Hotels & Car)</option>
              <option value="Luxury / Glamping">Luxury / Glamping & Resorts</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
            Special Requests / Companions (Optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="E.g., Traveling with family, easy hiking paths, best photography viewpoints"
            className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/20"
          />
        </div>

        <button
          onClick={handleGenerate}
          disabled={generating}
          className="w-full sm:w-auto py-2.5 px-6 rounded-xl bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-medium text-sm shadow-md shadow-teal-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
        >
          {generating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Mapping Itinerary...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Generate Travel Itinerary</span>
            </>
          )}
        </button>
      </div>

      {/* Recommendations Output */}
      {generating ? (
        <div className="py-16 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-teal-600 animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-500">Connecting travel routes and local insights...</p>
        </div>
      ) : recommendations.length > 0 ? (
        <div className="space-y-6">
          {recommendations.map((plan, idx) => {
            const title = plan.title || plan.destination;
            const isFav = favoritedTitles.has(title);
            const feedback = feedbackMap[title];

            return (
              <div
                key={idx}
                className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-md p-6 sm:p-7 space-y-5 animate-fade-in"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h3>
                      {plan.destination && (
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                          {plan.destination}
                        </span>
                      )}
                    </div>
                    {plan.overview && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                        {plan.overview}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-start shrink-0">
                    <button
                      onClick={() => handleFeedback(plan, 'like')}
                      className={`p-2 rounded-xl border transition-colors ${
                        feedback === 'like'
                          ? 'bg-teal-100 border-teal-300 text-teal-700 dark:bg-teal-950 dark:border-teal-700 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title="Like this trip"
                    >
                      <ThumbsUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleFeedback(plan, 'dislike')}
                      className={`p-2 rounded-xl border transition-colors ${
                        feedback === 'dislike'
                          ? 'bg-rose-100 border-rose-300 text-rose-700 dark:bg-rose-950 dark:border-rose-700 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title="Dislike this trip"
                    >
                      <ThumbsDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => toggleFavorite(plan)}
                      className={`p-2 rounded-xl border transition-colors ${
                        isFav
                          ? 'bg-amber-100 border-amber-300 text-amber-700 dark:bg-amber-950 dark:border-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title={isFav ? 'Remove favorite' : 'Save to favorites'}
                    >
                      <Bookmark className={`w-4 h-4 ${isFav ? 'fill-amber-500 text-amber-500' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Quick Meta Pills */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400">
                  {plan.estimated_budget && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      <Wallet className="w-3.5 h-3.5" />
                      {plan.estimated_budget}
                    </span>
                  )}
                  {plan.best_season && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                      <SunMedium className="w-3.5 h-3.5" />
                      Best: {plan.best_season}
                    </span>
                  )}
                </div>

                {/* Day-by-Day Itinerary */}
                {plan.itinerary && plan.itinerary.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                      Day-by-Day Schedule
                    </h4>
                    <div className="space-y-2.5">
                      {plan.itinerary.map((day, dIdx) => (
                        <div
                          key={dIdx}
                          className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-teal-700 dark:text-teal-300">
                              Day {day.day}: {day.title || day.activity}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {day.details || day.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Travel & Packing Advice */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {plan.travel_tips && (
                    <div className="p-3.5 rounded-2xl bg-teal-50/50 dark:bg-teal-950/30 border border-teal-100 dark:border-teal-900/40">
                      <span className="text-xs font-bold text-teal-900 dark:text-teal-200 block mb-1">
                        Local Travel & Route Advice
                      </span>
                      <p className="text-xs text-teal-800 dark:text-teal-300 leading-relaxed">
                        {plan.travel_tips}
                      </p>
                    </div>
                  )}

                  {plan.packing_checklist && plan.packing_checklist.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                        Essential Packing List
                      </span>
                      <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                        {plan.packing_checklist.map((item, pIdx) => (
                          <li key={pIdx} className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <Compass className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">Ready to explore Pakistan</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Select a region and duration above to generate an authentic travel plan.
          </p>
        </div>
      )}
    </div>
  );
}
