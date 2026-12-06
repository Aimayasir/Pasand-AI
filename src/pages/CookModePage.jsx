import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Timer,
  Play,
  Pause,
  Trash2,
  ListChecks,
  X,
  Mic,
  MicOff,
  Volume2,
  Languages,
  Sparkles,
  Sun,
  Minus,
  Plus,
  CheckSquare,
  Square,
  AlertCircle,
  Video,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';
import { scaleIngredient } from '../utils/quantityScaler';
import { parseStepDurationMinutes, formatTimerSeconds } from '../utils/stepDuration';
import { buildYoutubeEmbedUrl, buildYoutubeSearchUrl } from '../utils/youtubeHelpers';

function playTimerChime() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([220, 100, 220, 100, 220]);
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.25, 0.5].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime + offset);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.22);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export default function CookModePage() {
  const { recipeId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { success, error, info } = useToast();

  const [recipe, setRecipe] = useState(() => location.state?.recipe || null);
  const [loading, setLoading] = useState(!location.state?.recipe);
  const [stepIdx, setStepIdx] = useState(0);
  const [fontScale, setFontScale] = useState(1); // 0: normal, 1: large, 2: xl
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [checkedIngredients, setCheckedIngredients] = useState({});
  const [servings, setServings] = useState(() => {
    const base = location.state?.recipe?.servings;
    return parseInt(base, 10) || 4;
  });

  // Translation state
  const [language, setLanguage] = useState('en');
  const [translatedMap, setTranslatedMap] = useState({});
  const [translating, setTranslating] = useState(false);

  // Concurrent timers: [{ id, label, totalSec, remainingSec, running, done }]
  const [timers, setTimers] = useState([]);

  // Wake Lock
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef(null);

  // Voice control & TTS
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceSupported] = useState(
    () => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
  const [lastVoiceCmd, setLastVoiceCmd] = useState('');
  const recognitionRef = useRef(null);

  useEffect(() => {
    if (recipe) return;
    setLoading(true);
    apiRequest(`/api/recipes/${encodeURIComponent(recipeId)}`)
      .then((res) => {
        if (res?.recipe) {
          setRecipe(res.recipe);
          setServings(parseInt(res.recipe.servings, 10) || 4);
        }
      })
      .catch((err) => error(err.message || 'Could not load recipe.'))
      .finally(() => setLoading(false));
  }, [recipeId, recipe, error]);

  // Screen Wake Lock
  useEffect(() => {
    let mounted = true;
    async function requestWakeLock() {
      try {
        if ('wakeLock' in navigator) {
          const sentinel = await navigator.wakeLock.request('screen');
          if (!mounted) {
            sentinel.release().catch(() => {});
            return;
          }
          wakeLockRef.current = sentinel;
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    }
    requestWakeLock();
    return () => {
      mounted = false;
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
      }
    };
  }, []);

  // Tick active timers every second
  useEffect(() => {
    const interval = setInterval(() => {
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running || t.done) return t;
          if (t.remainingSec <= 1) {
            playTimerChime();
            return { ...t, remainingSec: 0, running: false, done: true };
          }
          return { ...t, remainingSec: t.remainingSec - 1 };
        })
      );
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const englishSteps = recipe?.steps || recipe?.instructions || [];
  const activeSteps =
    language !== 'en' && Array.isArray(translatedMap[language]) && translatedMap[language].length > 0
      ? translatedMap[language]
      : englishSteps;
  const totalSteps = activeSteps.length;
  const currentStepText = activeSteps[stepIdx] || '';
  const currentEnglishStep = englishSteps[stepIdx] || '';
  const detectedMinutes = parseStepDurationMinutes(currentEnglishStep);
  const isAiTranslated = language !== 'en' && Boolean(translatedMap[language]);

  const speakCurrentStep = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      info('Read aloud is not supported in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(currentStepText);
    utter.lang = language === 'ur' ? 'ur-PK' : language === 'hinglish' ? 'en-IN' : 'en-US';
    window.speechSynthesis.speak(utter);
  }, [currentStepText, language, info]);

  const startStepTimer = useCallback(
    (minutes) => {
      if (!minutes) return;
      const secs = minutes * 60;
      setTimers((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: `Step ${stepIdx + 1} (${minutes}m)`,
          totalSec: secs,
          remainingSec: secs,
          running: true,
          done: false,
        },
      ]);
      success(`Started ${minutes}-minute timer for Step ${stepIdx + 1}.`);
    },
    [stepIdx, success]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(totalSteps - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [totalSteps]);

  // Voice control (Web Speech API)
  const toggleVoiceControl = () => {
    if (!voiceSupported) {
      info('Voice control is not supported in this browser.');
      return;
    }
    if (voiceActive) {
      recognitionRef.current?.stop();
      setVoiceActive(false);
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = language === 'ur' ? 'ur-PK' : language === 'hinglish' ? 'en-IN' : 'en-US';

    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const cmd = String(last?.[0]?.transcript || '').trim().toLowerCase();
      setLastVoiceCmd(cmd);
      if (/(next|agla|اگلا)/.test(cmd)) {
        setStepIdx((i) => Math.min(totalSteps - 1, i + 1));
      } else if (/(back|previous|peechay|pichla|پیچھے)/.test(cmd)) {
        setStepIdx((i) => Math.max(0, i - 1));
      } else if (/(repeat|dobara|دوبارہ)/.test(cmd)) {
        speakCurrentStep();
      } else if (/(start timer|timer shuru|ٹائمر)/.test(cmd)) {
        if (detectedMinutes) startStepTimer(detectedMinutes);
      }
    };
    rec.onerror = () => {
      setVoiceActive(false);
    };
    rec.onend = () => {
      setVoiceActive(false);
    };
    recognitionRef.current = rec;
    rec.start();
    setVoiceActive(true);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleTranslate = async (targetLang) => {
    setLanguage(targetLang);
    if (targetLang === 'en' || translatedMap[targetLang]) return;
    setTranslating(true);
    try {
      const res = await apiRequest(`/api/recipes/${encodeURIComponent(recipeId)}/translate`, {
        method: 'POST',
        body: JSON.stringify({ language: targetLang, steps: englishSteps }),
      });
      if (Array.isArray(res?.steps)) {
        setTranslatedMap((prev) => ({ ...prev, [targetLang]: res.steps }));
      }
    } catch (err) {
      error(err.message || 'Could not translate steps.');
      setLanguage('en');
    } finally {
      setTranslating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <p className="text-sm font-medium">Loading Cooking Mode...</p>
      </div>
    );
  }

  if (!recipe) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col items-center justify-center p-6 text-center gap-4">
        <AlertCircle className="w-10 h-10 text-warning" />
        <h2 className="text-xl font-bold">Recipe not found</h2>
        <button
          onClick={() => navigate('/recipes')}
          className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold"
        >
          Back to Recipes
        </button>
      </div>
    );
  }

  const baseServings = parseInt(recipe.servings, 10) || 4;
  const ingredients = recipe.ingredients || [];
  const textSizeClass =
    fontScale === 0
      ? 'text-xl sm:text-2xl leading-relaxed'
      : fontScale === 1
        ? 'text-2xl sm:text-3xl leading-relaxed'
        : 'text-3xl sm:text-4xl leading-snug';
  const progressPct = totalSteps > 0 ? Math.round(((stepIdx + 1) / totalSteps) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Control Bar */}
      <header className="px-4 sm:px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Exit cooking mode"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-bold text-sm sm:text-base truncate">
              {recipe.title || recipe.recipe_name}
            </h1>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Step {stepIdx + 1} of {totalSteps || 1}
              </span>
              {wakeLockActive && (
                <span className="inline-flex items-center gap-1 text-primary dark:text-primary">
                  <Sun className="w-3 h-3" /> Screen awake
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Language / Translate */}
          <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <Languages className="w-3.5 h-3.5 text-slate-500 ml-1.5" />
            {[
              { id: 'en', label: 'EN' },
              { id: 'ur', label: 'اردو' },
              { id: 'hinglish', label: 'Hinglish' },
            ].map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => handleTranslate(l.id)}
                disabled={translating}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  language === l.id
                    ? 'bg-primary text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          {/* Font size */}
          <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.max(0, s - 1))}
              aria-label="Decrease text size"
              className="px-2 py-1 rounded-lg text-xs font-bold hover:bg-white dark:hover:bg-slate-700"
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.min(2, s + 1))}
              aria-label="Increase text size"
              className="px-2 py-1 rounded-lg text-xs font-bold hover:bg-white dark:hover:bg-slate-700"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={speakCurrentStep}
            aria-label="Read step aloud"
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Volume2 className="w-3.5 h-3.5 text-primary" />
            Read aloud
          </button>

          <button
            type="button"
            onClick={toggleVoiceControl}
            aria-label="Toggle voice commands"
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              voiceActive
                ? 'bg-danger border-danger text-white animate-pulse'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {voiceActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            {voiceActive ? 'Listening...' : 'Voice'}
          </button>

          <button
            type="button"
            onClick={() => setShowVideo((v) => !v)}
            aria-expanded={showVideo}
            className="px-3 py-1.5 rounded-xl border border-line hover:bg-primary-soft text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Video className="w-3.5 h-3.5 text-danger" />
            Watch while cooking
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open ingredient checklist"
            className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ListChecks className="w-3.5 h-3.5" />
            Ingredients ({ingredients.length})
          </button>
        </div>
      </header>

      {/* Progress Bar */}
      <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Collapsible Watch While Cooking Player */}
      {showVideo && (
        <div className="px-4 sm:px-6 py-3 bg-card border-b border-line">
          <div className="max-w-xl mx-auto">
            {recipe.videoId ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold truncate">{recipe.videoTitle || recipe.title || recipe.recipe_name}</span>
                  {recipe.channelName && <span className="text-mute">{recipe.channelName}</span>}
                </div>
                <div className="aspect-video rounded-2xl overflow-hidden bg-black">
                  <iframe
                    src={buildYoutubeEmbedUrl(recipe.videoId)}
                    title={recipe.videoTitle || 'Recipe Video'}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 py-2 text-xs">
                <span className="text-mute">No verified embed video yet for this dish.</span>
                <a
                  href={buildYoutubeSearchUrl(recipe.title || recipe.recipe_name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-primary text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <Video className="w-3.5 h-3.5" />
                  Search on YouTube (Video search)
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Timers Strip */}
      {timers.length > 0 && (
        <div className="px-4 sm:px-6 py-2.5 bg-accent-soft dark:bg-accent-soft border-b border-amber-200 dark:border-amber-900/50 flex flex-wrap gap-2">
          {timers.map((t) => (
            <div
              key={t.id}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                t.done
                  ? 'bg-danger text-white border-danger animate-bounce'
                  : 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-800'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>{t.label}:</span>
              <span className="font-mono">{t.done ? 'DONE!' : formatTimerSeconds(t.remainingSec)}</span>
              {!t.done && (
                <button
                  type="button"
                  onClick={() =>
                    setTimers((prev) =>
                      prev.map((x) => (x.id === t.id ? { ...x, running: !x.running } : x))
                    )
                  }
                  aria-label={t.running ? 'Pause timer' : 'Resume timer'}
                  className="p-0.5 hover:opacity-75"
                >
                  {t.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setTimers((prev) => prev.filter((x) => x.id !== t.id))}
                aria-label="Dismiss timer"
                className="p-0.5 hover:opacity-75"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Step Card */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-8 flex flex-col justify-between gap-6">
        <div className="my-auto space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-primary-soft dark:bg-primary-soft text-primary-dark dark:text-primary text-xs font-bold uppercase tracking-wider">
              Step {stepIdx + 1} / {totalSteps || 1}
            </span>
            {isAiTranslated && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-soft dark:bg-primary-soft text-primary-dark dark:text-primary text-[11px] font-semibold">
                <Sparkles className="w-3 h-3" />
                AI-translated
              </span>
            )}
            {lastVoiceCmd && (
              <span className="text-[11px] text-slate-500">Heard: &ldquo;{lastVoiceCmd}&rdquo;</span>
            )}
          </div>

          <p
            dir={language === 'ur' ? 'rtl' : 'ltr'}
            className={`${textSizeClass} font-medium text-slate-900 dark:text-white ${
              language === 'ur' ? 'font-urdu leading-[2.1]' : ''
            }`}
          >
            {translating ? 'Translating steps...' : currentStepText || 'No steps available.'}
          </p>

          {detectedMinutes && (
            <div>
              <button
                type="button"
                onClick={() => startStepTimer(detectedMinutes)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-accent hover:bg-accent text-white font-bold text-sm shadow-md transition-colors"
              >
                <Timer className="w-4 h-4" />
                Start timer ({detectedMinutes} min)
              </button>
            </div>
          )}

          {voiceActive && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Voice commands: say &ldquo;next / agla&rdquo;, &ldquo;back / peechay&rdquo;, &ldquo;repeat / dobara&rdquo;, or &ldquo;start timer / timer shuru karo&rdquo;.
            </p>
          )}
        </div>

        {/* Big Previous / Next Controls */}
        <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={stepIdx <= 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="py-4 px-6 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-900 disabled:opacity-40 font-bold text-base flex items-center justify-center gap-2 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
            Previous
          </button>
          <button
            type="button"
            disabled={stepIdx >= totalSteps - 1}
            onClick={() => setStepIdx((i) => Math.min(totalSteps - 1, i + 1))}
            className="py-4 px-6 rounded-2xl bg-primary hover:bg-primary-dark disabled:opacity-40 text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-colors"
          >
            Next
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </main>

      {/* Ingredient Checklist Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full p-6 overflow-y-auto shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <h2 className="font-bold text-lg">Ingredient Checklist</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close ingredient checklist"
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Servings Scaler */}
            <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-100 dark:bg-slate-800">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Servings
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setServings((s) => Math.max(1, s - 1))}
                  aria-label="Decrease servings"
                  className="p-1.5 rounded-lg bg-white dark:bg-slate-700 shadow-xs"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="font-bold text-sm min-w-[2ch] text-center">{servings}</span>
                <button
                  type="button"
                  onClick={() => setServings((s) => Math.min(24, s + 1))}
                  aria-label="Increase servings"
                  className="p-1.5 rounded-lg bg-white dark:bg-slate-700 shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <ul className="space-y-2.5">
              {ingredients.map((ing, idx) => {
                const scaled = scaleIngredient(ing, baseServings, servings);
                const checked = Boolean(checkedIngredients[idx]);
                const label = `${scaled.qty ? scaled.qty + ' ' : ''}${scaled.unit ? scaled.unit + ' ' : ''}${scaled.item || ing.name || ing}`;
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() =>
                        setCheckedIngredients((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className={`w-full text-left p-3 rounded-xl border flex items-center gap-3 transition-colors ${
                        checked
                          ? 'bg-primary-soft/70 dark:bg-primary-soft/30 border-primary dark:border-primary-dark line-through text-slate-400'
                          : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="text-sm font-medium">{label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
