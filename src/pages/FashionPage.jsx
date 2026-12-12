import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Sparkles,
  Shirt,
  Bookmark,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Palette,
  ShoppingBag,
  Wallet,
  Share2,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ShareCardModal } from '../components/ShareCardModal';
import { PREFERENCE_OPTIONS } from '../utils/constants';

const GENDER_BADGE = {
  female: { label: 'Women', ur: 'خواتین', cls: 'bg-pink-50 text-pink-800 dark:bg-pink-950/60 dark:text-pink-300' },
  male: { label: 'Men', ur: 'مرد', cls: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300' },
  unisex: { label: 'Unisex', ur: 'دونوں', cls: 'bg-fashion-soft text-fashion dark:bg-fashion-soft/60 dark:text-fashion' },
};

export default function FashionPage() {
  const { preferences } = useAuth();
  const { success, error, info } = useToast();
  const location = useLocation();

  const [fashionGender, setFashionGender] = useState(
    () => preferences?.fashion?.fashionGender || 'both'
  );
  const [occasion, setOccasion] = useState('Festive & Wedding');
  const [weather, setWeather] = useState('Mild / Pleasant');
  const [garmentFocus, setGarmentFocus] = useState('');
  const [sizeOverride, setSizeOverride] = useState('');
  const [stylePreference, setStylePreference] = useState('');
  const [notes, setNotes] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [recommendations, setRecommendations] = useState(
    () => location.state?.initialResults || []
  );

  // Favorites & Feedback
  const [favoritedTitles, setFavoritedTitles] = useState(new Set());
  const [feedbackMap, setFeedbackMap] = useState({});
  const [shareTarget, setShareTarget] = useState(null);

  useEffect(() => {
    if (preferences?.fashion?.fashionGender) {
      setFashionGender(preferences.fashion.fashionGender);
    }
    if (preferences?.fashion?.style) {
      setStylePreference(preferences.fashion.style);
    }
    if (preferences?.fashion?.size) {
      setSizeOverride(preferences.fashion.size);
    }
    if (location.state?.reRunPrompt) {
      setNotes(location.state.reRunPrompt);
    }
    apiRequest('/api/favorites?category=fashion')
      .then((res) => {
        const favs = Array.isArray(res) ? res : res?.favorites || [];
        setFavoritedTitles(new Set(favs.map((f) => f.title)));
      })
      .catch(() => {});
  }, [preferences, location.state]);

  const handleGenerate = async (e) => {
    e?.preventDefault();
    setHasSearched(true);
    setGenerating(true);
    try {
      const combinedNotes = [garmentFocus ? `Focus on: ${garmentFocus}` : '', notes || '']
        .filter(Boolean)
        .join('. ');
      const res = await apiRequest('/api/recommend', {
        method: 'POST',
        body: JSON.stringify({
          category: 'fashion',
          freeText: combinedNotes,
          preferences: {
            fashionGender,
            occasion,
            season: weather,
            style: stylePreference || preferences?.fashion?.style,
            colors: preferences?.fashion?.colors,
            size: sizeOverride || preferences?.fashion?.size,
            budget: preferences?.fashion?.budget,
          },
        }),
      });

      const list = Array.isArray(res.recommendations)
        ? res.recommendations.filter(Boolean)
        : res.recommendation
        ? [res.recommendation]
        : [];
      setRecommendations(list);
      if (list.length > 0) {
        success(`Curated ${list.length} stylish outfit combination(s)!`);
      } else {
        info('No outfits returned. Please try adjusting your filters.');
      }
    } catch (err) {
      error(err.message || 'Failed to generate fashion recommendation.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleFavorite = async (rec) => {
    const title = rec.title || rec.outfit_name || 'Outfit';
    const isFav = favoritedTitles.has(title);

    try {
      if (isFav) {
        const res = await apiRequest('/api/favorites?category=fashion');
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
            category: 'fashion',
            title,
            item: rec,
          }),
        });
        setFavoritedTitles((prev) => new Set(prev).add(title));
        success(`Saved "${title}" to your favorites!`);
      }
    } catch (err) {
      error(err.message || 'Could not update favorites.');
    }
  };

  const trackBrandOutbound = (brandId, categoryLabel) => {
    if (!brandId) return;
    apiRequest('/api/fashion/outbound', {
      method: 'POST',
      body: JSON.stringify({ brandId, category: categoryLabel || 'fashion' }),
    }).catch(() => {});
  };

  const handleFeedback = async (rec, sentiment) => {
    const title = rec.title || rec.outfit_name || 'Outfit';
    try {
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category: 'fashion',
          title,
          sentiment,
          tags: [occasion, weather].filter(Boolean),
        }),
      });
      setFeedbackMap((prev) => ({ ...prev, [title]: sentiment }));
      success(`Thanks! We'll use your ${sentiment} to refine future styles.`);
    } catch (err) {
      error(err.message || 'Feedback could not be recorded.');
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
          <Shirt className="w-6 h-6 text-fashion" />
          Pakistani Fashion & Wardrobe
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Personalized Pakistani style curations, festive wedding ensembles, and contemporary streetwear.
        </p>
      </div>

      {/* Generator Form */}
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2">
            Show me outfits for
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {PREFERENCE_OPTIONS.fashion.fashionGenderOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setFashionGender(opt.value);
                  setGarmentFocus('');
                  setSizeOverride('');
                }}
                className={`p-2.5 rounded-xl border text-xs font-medium text-center transition-all ${
                  fashionGender === opt.value
                    ? 'border-fashion bg-fashion-soft text-fashion dark:bg-fashion/60 dark:text-fashion font-semibold shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                }`}
              >
                <span>{opt.label}</span>{' '}
                <span className="opacity-80" dir="rtl">({opt.labelUr})</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Occasion / Event
            </label>
            <select
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-fashion/20"
            >
              <option value="Festive & Wedding">Festive Mehndi / Barat / Walima</option>
              <option value="Casual Dinner">Casual Brunch / Dinner Outing</option>
              <option value="Office & Professional Work">Office / Formal Meeting</option>
              <option value="Eid & Festive Gathering">Eid Festive Traditional</option>
              <option value="University & Campus">College / Street Smart</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Weather & Season
            </label>
            <select
              value={weather}
              onChange={(e) => setWeather(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-fashion/20"
            >
              <option value="Summer">Hot / Humid Summer (Breathable Lawn/Cotton)</option>
              <option value="Mild / Pleasant">Mild / Pleasant (Spring/Autumn Silk/Jacquard)</option>
              <option value="Winter">Chilly Winter (Velvet / Pashmina Shawls / Khaddar)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Outfit / Footwear Type
            </label>
            <select
              value={garmentFocus}
              onChange={(e) => setGarmentFocus(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-fashion/20"
            >
              <option value="">Any matching style</option>
              {(PREFERENCE_OPTIONS.fashion.garmentCategoriesByGender[fashionGender] || []).map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Size {fashionGender === 'male' ? '(Chest / Waist)' : ''}
            </label>
            <select
              value={sizeOverride}
              onChange={(e) => setSizeOverride(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-fashion/20"
            >
              {(PREFERENCE_OPTIONS.fashion.sizeByGender[fashionGender] || ['XS', 'S', 'M', 'L', 'XL', 'XXL']).map((sz) => (
                <option key={sz} value={sz}>{sz}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
            Specific Details / Color Requests (Optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              fashionGender === 'male'
                ? 'E.g., Charcoal waistcoat over white kurta with Peshawari chappal'
                : 'E.g., Emerald green and gold accents, cotton kurta or festive wear'
            }
            className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-fashion/20"
          />
        </div>

        <button
          onClick={handleGenerate}
          disabled={generating}
          className="w-full sm:w-auto py-2.5 px-6 rounded-xl bg-fashion hover:bg-fashion active:bg-fashion text-white font-medium text-sm shadow-md shadow-fashion/20 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
        >
          {generating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Styling Outfits...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Generate Outfit Recommendations</span>
            </>
          )}
        </button>
      </div>

      {/* Recommendations Output */}
      {generating ? (
        <div className="py-16 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-fashion animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-500">Styling Pakistani designer looks for you...</p>
        </div>
      ) : recommendations.length > 0 ? (
        <div className="space-y-6">
          {recommendations.map((outfit, idx) => {
            if (!outfit) return null;
            const title = outfit.title || outfit.outfit_name || `Outfit ${idx + 1}`;
            const isFav = favoritedTitles.has(title);
            const feedback = feedbackMap[title];
            const palette = outfit.colorPalette || outfit.color_palette || [];
            const shops = outfit.whereToShop || outfit.where_to_shop || [];
            const why = outfit.whyRecommended || outfit.why_recommended || outfit.description;

            return (
              <div
                key={idx}
                className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-md p-6 sm:p-7 space-y-5 animate-fade-in"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h3>
                      {(() => {
                        const gKey = outfit.gender || 'unisex';
                        const badge = GENDER_BADGE[gKey] || GENDER_BADGE.unisex;
                        return (
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${badge.cls}`}>
                            <span>{badge.label}</span>
                            <span dir="rtl">· {badge.ur}</span>
                          </span>
                        );
                      })()}
                      {outfit.estimatedCostRs && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-fashion-soft text-fashion dark:bg-fashion/60 dark:text-fashion">
                          <Wallet className="w-3 h-3" />
                          Rs. {Number(outfit.estimatedCostRs).toLocaleString()}
                        </span>
                      )}
                    </div>
                    {why && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                        {why}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-start shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setShareTarget({
                          title,
                          item: outfit,
                          facts: [
                            occasion,
                            weather,
                            outfit.estimatedCostRs ? `Rs. ${Number(outfit.estimatedCostRs).toLocaleString()}` : 'Pakistani Style',
                          ],
                        })
                      }
                      className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-fashion hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      title="Share outfit card"
                      aria-label="Share outfit card"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleFeedback(outfit, 'like')}
                      className={`p-2 rounded-xl border transition-colors ${
                        feedback === 'like'
                          ? 'bg-fashion-soft border-fashion text-fashion dark:bg-fashion dark:border-fashion dark:text-fashion'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title="Like this outfit"
                    >
                      <ThumbsUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleFeedback(outfit, 'dislike')}
                      className={`p-2 rounded-xl border transition-colors ${
                        feedback === 'dislike'
                          ? 'bg-danger/10 border-danger text-danger dark:bg-danger/10 dark:border-danger dark:text-danger'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title="Dislike this outfit"
                    >
                      <ThumbsDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => toggleFavorite(outfit)}
                      className={`p-2 rounded-xl border transition-colors ${
                        isFav
                          ? 'bg-accent-soft border-amber-300 text-amber-700 dark:bg-accent-soft dark:border-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                      title={isFav ? 'Remove favorite' : 'Save to favorites'}
                    >
                      <Bookmark className={`w-4 h-4 ${isFav ? 'fill-amber-500 text-warning' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Outfit Pieces Grid */}
                {outfit.pieces && outfit.pieces.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Ensemble Breakdown
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {outfit.pieces.map((piece, pIdx) => (
                        <div
                          key={pIdx}
                          className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-wider text-fashion dark:text-fashion block mb-1">
                            {typeof piece === 'string' ? `Piece ${pIdx + 1}` : piece.item || 'Piece'}
                          </span>
                          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                            {typeof piece === 'string' ? piece : piece.notes || piece.details || piece.description || ''}
                          </p>
                          {typeof piece === 'object' && Array.isArray(piece.brandLinks) && piece.brandLinks.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {piece.brandLinks.map((bl, bIdx) => (
                                <a
                                  key={bIdx}
                                  href={bl.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => trackBrandOutbound(bl.brandId, piece.item || title)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-fashion/30 text-fashion hover:bg-fashion-soft/60"
                                >
                                  <span>{bl.label}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Color Palette & Where to Shop */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {palette.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                        <Palette className="w-3.5 h-3.5 text-fashion" />
                        Color Palette
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {palette.map((col, cIdx) => (
                          <span
                            key={cIdx}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 shadow-2xs border border-slate-200 dark:border-slate-600"
                          >
                            {col}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {(Array.isArray(outfit.brandLinks) && outfit.brandLinks.length > 0 || shops.length > 0) && (
                    <div className="p-3.5 rounded-2xl bg-fashion-soft/50 dark:bg-fashion/30 border border-fashion-soft dark:border-fashion/40 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-fashion dark:text-fashion">
                          <ShoppingBag className="w-3.5 h-3.5 text-fashion" />
                          Where to Shop
                        </div>
                        {Array.isArray(outfit.brandLinks) && outfit.brandLinks.some((b) => b.isAffiliate) && (
                          <span className="text-[10px] font-medium text-slate-500">Affiliate link</span>
                        )}
                      </div>
                      {Array.isArray(outfit.brandLinks) && outfit.brandLinks.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {outfit.brandLinks.map((bl, sIdx) => (
                            <a
                              key={sIdx}
                              href={bl.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => trackBrandOutbound(bl.brandId, title)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white/90 dark:bg-slate-800 text-fashion border border-fashion/40 hover:bg-fashion-soft transition-colors"
                            >
                              <span>{bl.label}</span>
                              {bl.priceTier && (
                                <span className="px-1.5 py-0.2 rounded bg-fashion-soft/70 text-[10px] uppercase">
                                  {bl.priceTier}
                                </span>
                              )}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {shops.map((shop, sIdx) => (
                            <span
                              key={sIdx}
                              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white/80 dark:bg-slate-800 text-fashion dark:text-fashion border border-fashion/50 dark:border-fashion/50"
                            >
                              {shop}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Availability and prices are on the brand&apos;s website.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <Shirt className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">
            {hasSearched ? 'No matching outfits found' : 'Ready to style'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {hasSearched
              ? 'Try switching to "Both" or adjusting your occasion, season, or outfit type filters.'
              : 'Choose your audience, occasion, and weather above, then generate custom Pakistani fashion sets.'}
          </p>
        </div>
      )}
      <ShareCardModal
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        category="fashion"
        title={shareTarget?.title || ''}
        item={shareTarget?.item}
        facts={shareTarget?.facts || []}
      />
    </div>
  );
}
