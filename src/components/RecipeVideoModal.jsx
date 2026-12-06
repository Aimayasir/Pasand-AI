import React, { useEffect, useRef, useState } from 'react';
import { X, ExternalLink, Video, AlertCircle } from 'lucide-react';
import {
  buildYoutubeEmbedUrl,
  buildYoutubeSearchUrl,
  buildYoutubeWatchUrl,
} from '../utils/youtubeHelpers';

export function RecipeVideoModal({ open, onClose, recipeTitle, videoId, videoTitle, channelName }) {
  const closeBtnRef = useRef(null);
  const [embedFailed, setEmbedFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmbedFailed(false);
    closeBtnRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !videoId) return null;

  const embedUrl = buildYoutubeEmbedUrl(videoId);
  const watchUrl = buildYoutubeWatchUrl(videoId);
  const searchUrl = buildYoutubeSearchUrl(recipeTitle);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Recipe video for ${recipeTitle}`}
      onClick={onClose}
    >
      <div
        className="bg-card border border-line rounded-3xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-base text-ink truncate">
              {videoTitle || recipeTitle}
            </h3>
            {channelName && (
              <p className="text-xs text-mute mt-0.5">Channel: {channelName}</p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="p-2 rounded-xl hover:bg-primary-soft text-ink shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {embedFailed ? (
          <div className="p-8 rounded-2xl bg-paper border border-line text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-warning mx-auto" />
            <p className="text-sm font-semibold text-ink">
              Video embed could not be loaded.
            </p>
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
            >
              <Video className="w-4 h-4" />
              Search on YouTube
            </a>
          </div>
        ) : (
          <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black">
            <iframe
              src={embedUrl}
              title={videoTitle || recipeTitle}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              onError={() => setEmbedFailed(true)}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setEmbedFailed(true)}
            className="text-mute hover:text-ink underline"
          >
            Player not loading? Switch to YouTube search
          </button>
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-line hover:bg-primary-soft font-semibold text-ink"
          >
            Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
