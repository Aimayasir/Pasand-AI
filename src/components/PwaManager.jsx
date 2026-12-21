import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Share, X, Loader2 } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const DISMISS_KEY = 'pasand_pwa_dismissed_at';
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function wasDismissedRecently() {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < ONE_WEEK_MS;
  } catch {
    return false;
  }
}

function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isWebKit = /WebKit/.test(ua);
  const isOther = /CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isWebKit && !isOther;
}

export default function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(() => wasDismissedRecently() || isStandaloneMode());
  const [wakingServer, setWakingServer] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegistered(r) {
      if (r) {
        setInterval(() => {
          r.update().catch(() => {});
        }, 60 * 60 * 1000);
      }
    },
  });

  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      if (!wasDismissedRecently() && !isStandaloneMode()) {
        setDeferredPrompt(e);
      }
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    if (!wasDismissedRecently() && !isStandaloneMode() && isIosSafari()) {
      setShowIosHint(true);
    }

    const handleWaking = (e) => {
      setWakingServer(Boolean(e?.detail?.waking));
    };
    window.addEventListener('pasand:server-waking', handleWaking);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('pasand:server-waking', handleWaking);
    };
  }, []);

  const dismissInstall = () => {
    setDismissed(true);
    setDeferredPrompt(null);
    setShowIosHint(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch {
      // ignore
    }
    dismissInstall();
  };

  return (
    <>
      {/* Render cold-start waking screen */}
      {wakingServer && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-paper/95 dark:bg-slate-950/95 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="p-6 rounded-3xl bg-card border border-line shadow-lg max-w-sm w-full space-y-3">
            <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto" />
            <h2 className="text-base font-bold text-ink">Waking up the server...</h2>
            <p className="text-xs text-mute">
              Our free hosting server is starting up. This usually takes a few seconds.
            </p>
          </div>
        </div>
      )}

      {/* Service worker update prompt */}
      {needRefresh && (
        <div
          role="alert"
          className="fixed top-4 right-4 z-50 max-w-sm bg-card border border-primary/30 shadow-xl rounded-2xl p-3.5 flex items-center gap-3"
        >
          <RefreshCw className="w-4 h-4 text-primary shrink-0" />
          <span className="text-xs font-medium text-ink">New version available, refresh</span>
          <button
            type="button"
            onClick={() => updateServiceWorker(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary-dark"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Close update notice"
            className="p-1.5 text-mute hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Install Pasand AI banner (Android beforeinstallprompt or iOS Safari hint) */}
      {!dismissed && (deferredPrompt || showIosHint) && (
        <div
          role="region"
          aria-label="Install Pasand AI"
          className="fixed bottom-20 md:bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-40 bg-card border border-line shadow-xl rounded-2xl p-3.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/pwa-192x192.png" alt="Pasand AI" className="w-9 h-9 rounded-xl shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink truncate">Install Pasand AI</p>
              {deferredPrompt ? (
                <p className="text-[11px] text-mute truncate">Fast access to recipes, planner &amp; chat</p>
              ) : (
                <p className="text-[11px] text-mute flex items-center gap-1">
                  Tap <Share className="w-3 h-3 inline text-primary" /> then &ldquo;Add to Home Screen&rdquo;
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {deferredPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                Install
              </button>
            )}
            <button
              type="button"
              onClick={dismissInstall}
              aria-label="Dismiss install banner"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-mute hover:text-ink hover:bg-primary-soft/50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
