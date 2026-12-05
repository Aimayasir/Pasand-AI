import React, { useState } from 'react';
import { Utensils, Shirt, MapPin, ExternalLink, Sparkles } from 'lucide-react';

export function VerifiedMediaHero({
  title,
  category = 'recipes',
  imageUrl = null,
  imageCredit = null,
  imageLicense = null,
  imageSource = 'placeholder',
  imageSourceUrl = null,
  photos = null,
  compact = false,
}) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const photoList = Array.isArray(photos) && photos.length > 0
    ? photos
    : imageUrl
      ? [{ imageUrl, imageCredit, imageLicense, imageSource, imageSourceUrl }]
      : [];

  const current = photoList[activeIdx] || null;
  const hasPhoto = Boolean(current?.imageUrl && !errored);

  const Icon =
    category === 'fashion' ? Shirt : category === 'travel' ? MapPin : Utensils;

  const gradientClass =
    category === 'fashion'
      ? 'from-indigo-500/15 via-violet-500/10 to-slate-200/40 dark:from-indigo-950/60 dark:via-violet-950/40 dark:to-slate-900'
      : category === 'travel'
        ? 'from-teal-500/15 via-emerald-500/10 to-slate-200/40 dark:from-teal-950/60 dark:via-emerald-950/40 dark:to-slate-900'
        : 'from-emerald-500/15 via-amber-500/10 to-slate-200/40 dark:from-emerald-950/60 dark:via-amber-950/40 dark:to-slate-900';

  const heightClass = compact ? 'h-36' : 'h-48 sm:h-56';

  if (!hasPhoto) {
    return (
      <div
        className={`relative w-full ${heightClass} rounded-2xl overflow-hidden bg-gradient-to-br ${gradientClass} border border-slate-200/70 dark:border-slate-800 flex flex-col items-center justify-center p-4 text-center`}
      >
        <div className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 shadow-sm mb-2">
          <Icon className="w-6 h-6 text-slate-600 dark:text-slate-300" />
        </div>
        <p className="text-xs font-bold text-slate-700 dark:text-slate-200 line-clamp-2 max-w-xs">
          {title}
        </p>
        <span className="mt-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
          Verified photo coming soon
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        className={`relative w-full ${heightClass} rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-800`}
      >
        {!loaded && (
          <div className="absolute inset-0 animate-pulse bg-slate-200 dark:bg-slate-800" />
        )}
        <img
          src={current.imageUrl}
          alt={title || 'Pasand AI photo'}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {current.imageSource === 'ai_illustration' && (
          <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-900/80 text-white backdrop-blur-sm">
            <Sparkles className="w-3 h-3 text-amber-300" />
            AI illustration
          </span>
        )}

        {(current.imageCredit || current.imageLicense) && (
          <div className="absolute bottom-2 right-2 max-w-[90%]">
            {current.imageSourceUrl ? (
              <a
                href={current.imageSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium bg-slate-950/70 hover:bg-slate-950/90 text-slate-100 backdrop-blur-sm transition-colors truncate"
              >
                <span className="truncate">
                  Photo: {current.imageCredit || 'Contributor'} / {current.imageLicense || 'License'}
                </span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ) : (
              <span className="inline-flex items-center px-2 py-1 rounded-lg text-[10px] font-medium bg-slate-950/70 text-slate-100 backdrop-blur-sm truncate">
                Photo: {current.imageCredit || 'Contributor'} / {current.imageLicense || 'Curated'}
              </span>
            )}
          </div>
        )}
      </div>

      {photoList.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {photoList.map((p, idx) => (
            <button
              key={p.imageUrl + idx}
              type="button"
              onClick={() => {
                setLoaded(false);
                setErrored(false);
                setActiveIdx(idx);
              }}
              className={`relative w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                idx === activeIdx
                  ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                  : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
              }`}
              title={p.itemName || `Photo ${idx + 1}`}
            >
              <img
                src={p.imageUrl}
                alt={p.itemName || `${title} ${idx + 1}`}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
