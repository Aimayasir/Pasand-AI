import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Sparkles, Loader2 } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';

export default function PricingPage() {
  const [plans, setPlans] = useState([]);
  const [currentPlanId, setCurrentPlanId] = useState('free');
  const [loading, setLoading] = useState(true);
  const { error } = useToast();

  useEffect(() => {
    Promise.all([apiRequest('/api/billing/plans'), apiRequest('/api/billing/status')])
      .then(([plansRes, statusRes]) => {
        setPlans(plansRes?.plans || []);
        setCurrentPlanId(statusRes?.plan?.id || 'free');
      })
      .catch((err) => {
        error(err.message || 'Could not load pricing plans.');
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
        <p className="text-sm text-slate-500">Loading plans...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12 max-w-5xl mx-auto">
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5" /> Simple B2C Plans in PKR
        </div>
        <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white">
          Choose the Plan That Fits Your Family
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
          Start free with 10 AI recommendations per day, or upgrade to Premium for unlimited meal planning, WhatsApp shopping exports, and up to 4 family allergy profiles.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {plans.map((p) => {
          const isPremium = p.id === 'premium';
          const isCurrent = currentPlanId === p.id;

          return (
            <div
              key={p.id}
              className={`rounded-3xl p-7 border flex flex-col justify-between space-y-6 transition-all ${
                isPremium
                  ? 'bg-gradient-to-b from-emerald-50/70 to-white dark:from-emerald-950/30 dark:to-slate-900 border-emerald-500 shadow-lg'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xs'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {isPremium && <Crown className="w-5 h-5 text-amber-500" />}
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white">{p.name}</h3>
                  </div>
                  {isCurrent && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                      Current Plan
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                    Rs. {Number(p.pricePkr).toLocaleString()}
                  </span>
                  <span className="text-xs text-slate-500">/ {p.interval}</span>
                </div>

                <ul className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                  {(p.features || []).map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                {isCurrent ? (
                  <Link
                    to="/billing"
                    className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-center block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Manage in Billing
                  </Link>
                ) : (
                  <Link
                    to="/billing"
                    state={{ selectedPlan: p.id }}
                    className={`w-full py-2.5 px-4 rounded-xl text-center block text-xs sm:text-sm font-semibold transition-all ${
                      isPremium
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20'
                        : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white'
                    }`}
                  >
                    {isPremium ? 'Upgrade to Premium' : 'Switch to Free'}
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
