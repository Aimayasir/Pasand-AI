import React, { useState } from 'react';
import {
  Building2,
  ExternalLink,
  MessageCircle,
  Send,
  ShieldCheck,
  AlertTriangle,
  Bell,
  X,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

function buildClientWaMessage({ destination, days, budgetTier, travelers, preferredMonth, specialRequests, language }) {
  if (language === 'ur') {
    return `السلام علیکم! میں Pasand AI کے ذریعے ${destination} کے سفر کے لیے کوٹیشن چاہتا/چاہتی ہوں:\n• مدت: ${days}\n• بجٹ: ${budgetTier}\n• مسافر: ${travelers}\n• متوقع مہینہ: ${preferredMonth}\n• خاص درخواست: ${specialRequests}`;
  }
  if (language === 'hinglish') {
    return `Salam! Main Pasand AI ke zariye ${destination} trip ka quote lena chahta/chahti hoon:\n• Days: ${days}\n• Budget: ${budgetTier}\n• Travelers: ${travelers}\n• Preferred month: ${preferredMonth}\n• Special requests: ${specialRequests}`;
  }
  return `Hello! I found you on Pasand AI and would like a quote for ${destination}:\n• Trip length: ${days}\n• Budget tier: ${budgetTier}\n• Travelers: ${travelers}\n• Preferred month: ${preferredMonth}\n• Special requests: ${specialRequests}`;
}

export function TravelAgenciesSection({ plan, region }) {
  const { user } = useAuth();
  const { success, error } = useToast();
  const agencies = Array.isArray(plan?.agencies) ? plan.agencies : [];
  const destination = plan?.destination || plan?.title || region || 'Pakistan';
  const daysStr = `${(plan?.days || []).length || 3} days`;

  const [notified, setNotified] = useState(false);
  const [waAgency, setWaAgency] = useState(null);
  const [waLang, setWaLang] = useState('en');
  const [waTravelers, setWaTravelers] = useState(2);
  const [waMonth, setWaMonth] = useState(plan?.bestSeason || 'Flexible');
  const [waNotes, setWaNotes] = useState('None');
  const [waText, setWaText] = useState('');

  const [quoteAgency, setQuoteAgency] = useState(null);
  const [qName, setQName] = useState(user?.name || '');
  const [qPhone, setQPhone] = useState('');
  const [qEmail, setQEmail] = useState(user?.email || '');
  const [qTravelers, setQTravelers] = useState(2);
  const [qDates, setQDates] = useState(plan?.bestSeason || 'Flexible');
  const [qNotes, setQNotes] = useState('');
  const [qConsent, setQConsent] = useState(false);
  const [qHoneypot, setQHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const trackOutbound = (agencyId, action) => {
    apiRequest('/api/travel/outbound', {
      method: 'POST',
      body: JSON.stringify({ agencyId, action, destination }),
    }).catch(() => {});
  };

  const openWaEditor = (agency) => {
    setWaAgency(agency);
    const msg = buildClientWaMessage({
      destination,
      days: daysStr,
      budgetTier: agency.priceTier || 'moderate',
      travelers: waTravelers,
      preferredMonth: waMonth,
      specialRequests: waNotes,
      language: waLang,
    });
    setWaText(msg);
  };

  const updateWaPreview = (nextLang, nextTrav, nextMonth, nextNotes) => {
    if (!waAgency) return;
    setWaText(
      buildClientWaMessage({
        destination,
        days: daysStr,
        budgetTier: waAgency.priceTier || 'moderate',
        travelers: nextTrav,
        preferredMonth: nextMonth,
        specialRequests: nextNotes,
        language: nextLang,
      })
    );
  };

  const handleNotify = async () => {
    try {
      const res = await apiRequest('/api/travel/notify', {
        method: 'POST',
        body: JSON.stringify({ region: destination }),
      });
      setNotified(true);
      success(res?.message || `We will notify you when agencies cover ${destination}.`);
    } catch (err) {
      error(err.message || 'Could not save notification request.');
    }
  };

  const handleSubmitQuote = async (e) => {
    e.preventDefault();
    if (!quoteAgency) return;
    if (!qConsent) {
      error('Please tick the consent checkbox before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/travel/leads', {
        method: 'POST',
        body: JSON.stringify({
          agencyId: quoteAgency.id,
          itineraryId: plan?.destinationId || plan?.title || '',
          destination,
          name: qName,
          phone: qPhone,
          email: qEmail,
          travelers: Number(qTravelers) || 2,
          preferredDates: qDates,
          notes: qNotes,
          consent: true,
          website_hp: qHoneypot,
        }),
      });
      success(res?.message || `Quote request sent to ${quoteAgency.name}!`);
      setQuoteAgency(null);
      setQConsent(false);
      setQNotes('');
    } catch (err) {
      error(err.message || 'Could not submit quote inquiry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-travel flex items-center gap-1.5">
          <Building2 className="w-4 h-4" />
          Book or get a quote
        </h4>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
        Pasand AI only connects you with listed agencies. Please verify the agency&apos;s license, reviews and terms before paying.
      </p>

      {agencies.length === 0 ? (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            No listed travel agencies cover {destination} yet.
          </p>
          <button
            type="button"
            disabled={notified}
            onClick={handleNotify}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-travel text-white text-xs font-semibold disabled:opacity-60 self-start sm:self-auto"
          >
            <Bell className="w-3.5 h-3.5" />
            {notified ? 'Notification requested' : 'Notify me when agencies are available'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {agencies.map((ag) => {
            const cleanWa = String(ag.whatsappNumber || '').replace(/[^\d]/g, '');
            return (
              <div
                key={ag.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-sm text-slate-900 dark:text-white leading-snug">
                      {ag.name}
                    </div>
                    <div className="flex flex-wrap gap-1 shrink-0">
                      {ag.sponsored && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Sponsored
                        </span>
                      )}
                      {ag.verificationStatus === 'verified' ? (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <ShieldCheck className="w-3 h-3" /> Verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                          <AlertTriangle className="w-3 h-3" /> Unverified
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-travel-soft text-travel">
                      {ag.priceTier}
                    </span>
                    {(ag.specialties || []).slice(0, 3).map((sp) => (
                      <span
                        key={sp}
                        className="px-2 py-0.5 rounded-md text-[10px] bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 capitalize"
                      >
                        {sp}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ag.websiteUrl && (
                    <a
                      href={ag.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackOutbound(ag.id, 'website')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-travel"
                    >
                      <span>Visit website</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {cleanWa && (
                    <button
                      type="button"
                      onClick={() => openWaEditor(ag)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp inquiry</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteAgency(ag);
                      setQName(user?.name || '');
                      setQEmail(user?.email || '');
                      setQConsent(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-travel hover:opacity-90 text-white text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Request a quote</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* WhatsApp Inquiry Editable Preview Modal */}
      {waAgency && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm">WhatsApp Inquiry — {waAgency.name}</h4>
              <button type="button" onClick={() => setWaAgency(null)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <select
                value={waLang}
                onChange={(e) => {
                  setWaLang(e.target.value);
                  updateWaPreview(e.target.value, waTravelers, waMonth, waNotes);
                }}
                className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="en">English</option>
                <option value="hinglish">Hinglish</option>
                <option value="ur">Urdu</option>
              </select>
              <input
                type="number"
                min={1}
                max={50}
                value={waTravelers}
                onChange={(e) => {
                  const v = Number(e.target.value) || 1;
                  setWaTravelers(v);
                  updateWaPreview(waLang, v, waMonth, waNotes);
                }}
                placeholder="Travelers"
                className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={waMonth}
                onChange={(e) => {
                  setWaMonth(e.target.value);
                  updateWaPreview(waLang, waTravelers, e.target.value, waNotes);
                }}
                placeholder="Month"
                className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <textarea
              rows={5}
              value={waText}
              onChange={(e) => setWaText(e.target.value)}
              dir={waLang === 'ur' ? 'rtl' : 'ltr'}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWaAgency(null)}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <a
                href={`https://wa.me/${String(waAgency.whatsappNumber || '').replace(/[^\d]/g, '')}?text=${encodeURIComponent(waText)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackOutbound(waAgency.id, 'whatsapp');
                  setWaAgency(null);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Open WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Request a Quote Form Modal */}
      {quoteAgency && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitQuote}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm">Request a Quote — {quoteAgency.name}</h4>
              <button type="button" onClick={() => setQuoteAgency(null)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            {/* Honeypot spam trap */}
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={qHoneypot}
              onChange={(e) => setQHoneypot(e.target.value)}
              className="hidden"
              aria-hidden="true"
            />
            <input
              type="text"
              required
              value={qName}
              onChange={(e) => setQName(e.target.value)}
              placeholder="Your full name *"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <input
              type="tel"
              required
              value={qPhone}
              onChange={(e) => setQPhone(e.target.value)}
              placeholder="Phone / WhatsApp (+923001234567) *"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <input
              type="email"
              value={qEmail}
              onChange={(e) => setQEmail(e.target.value)}
              placeholder="Email (optional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                max={50}
                value={qTravelers}
                onChange={(e) => setQTravelers(e.target.value)}
                placeholder="Travelers"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <input
                type="text"
                value={qDates}
                onChange={(e) => setQDates(e.target.value)}
                placeholder="Preferred dates / month"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <textarea
              rows={2}
              value={qNotes}
              onChange={(e) => setQNotes(e.target.value)}
              placeholder="Special requests or notes (optional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={qConsent}
                onChange={(e) => setQConsent(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <span>
                I consent to share these trip details with <strong>{quoteAgency.name}</strong> so they can contact me with a quote.
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuoteAgency(null)}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-travel text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Submit Quote Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
