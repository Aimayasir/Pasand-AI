import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CreditCard,
  Crown,
  Users,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const ALLERGY_OPTIONS = ['Nuts', 'Dairy', 'Gluten', 'Egg', 'Shellfish', 'Soy', 'Fish'];

export default function BillingPage() {
  const { premiumEnabled } = useAuth();
  const { success, error, info } = useToast();
  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState(null);
  const [provider, setProvider] = useState('mock');
  const [checkingOut, setCheckingOut] = useState(false);

  // Family member form
  const [memberName, setMemberName] = useState('');
  const [memberDiet, setMemberDiet] = useState('Any Diet');
  const [memberAllergies, setMemberAllergies] = useState([]);
  const [addingMember, setAddingMember] = useState(false);

  const loadBilling = async () => {
    try {
      const data = await apiRequest('/api/billing/status');
      setStatusData(data);
    } catch (err) {
      error(err.message || 'Could not load billing status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBilling();
  }, []);

  const handleCheckout = async () => {
    setCheckingOut(true);
    try {
      const res = await apiRequest('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId: 'premium', provider }),
      });
      if (res.status === 'active') {
        success(res.message || 'Premium plan activated!');
        await loadBilling();
      } else {
        info(res.message || 'Payment adapter initialized.');
      }
    } catch (err) {
      error(err.message || 'Checkout failed.');
    } finally {
      setCheckingOut(false);
    }
  };

  const handleCancel = async () => {
    try {
      const res = await apiRequest('/api/billing/cancel', { method: 'POST' });
      success(res.message || 'Subscription cancelled.');
      await loadBilling();
    } catch (err) {
      error(err.message || 'Could not cancel subscription.');
    }
  };

  const toggleMemberAllergy = (item) => {
    setMemberAllergies((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  const handleAddFamilyMember = async (e) => {
    e.preventDefault();
    if (!memberName.trim()) return;
    setAddingMember(true);
    try {
      await apiRequest('/api/billing/family-profiles', {
        method: 'POST',
        body: JSON.stringify({
          name: memberName.trim(),
          diet: memberDiet,
          allergies: memberAllergies,
        }),
      });
      setMemberName('');
      setMemberAllergies([]);
      success('Family member profile added!');
      await loadBilling();
    } catch (err) {
      error(err.message || 'Could not add family profile.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleDeleteFamilyMember = async (id) => {
    try {
      await apiRequest(`/api/billing/family-profiles/${id}`, { method: 'DELETE' });
      info('Family member removed.');
      await loadBilling();
    } catch (err) {
      error(err.message || 'Failed to remove family member.');
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
        <p className="text-sm text-slate-500">Loading billing & usage...</p>
      </div>
    );
  }

  const plan = statusData?.plan || { id: 'free', name: 'Free', pricePkr: 0 };
  const usage = statusData?.usage || {};
  const familyProfiles = statusData?.familyProfiles || [];
  const isPremium = plan.id === 'premium';

  return (
    <div className="space-y-6 pb-12 max-w-4xl">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            {premiumEnabled ? <CreditCard className="w-6 h-6 text-primary" /> : <Users className="w-6 h-6 text-primary" />}
            {premiumEnabled ? 'Billing, Usage & Family Profiles' : 'Family Profiles'}
          </h2>
          {!premiumEnabled && (
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-primary-soft text-primary">
              Free for everyone during beta
            </span>
          )}
        </div>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {premiumEnabled
            ? 'Manage your subscription, check daily/weekly limits, and configure family allergy profiles.'
            : 'Configure up to 4 family member allergy & dietary profiles — included free for everyone during beta.'}
        </p>
      </div>

      {premiumEnabled && (
        <>
          {/* Current Plan & Usage Meters */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crown className={`w-5 h-5 ${isPremium ? 'text-warning' : 'text-slate-400'}`} />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                {plan.name} Plan
              </h3>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary">
              Rs. {Number(plan.pricePkr || 0).toLocaleString()}/mo
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600 dark:text-slate-400">AI Recommendations Today</span>
                <span className="font-bold">
                  {usage.aiRecommendationsToday || 0} / {usage.dailyAiLimit ?? '∞'}
                </span>
              </div>
              {usage.dailyAiLimit && (
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, ((usage.aiRecommendationsToday || 0) / usage.dailyAiLimit) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600 dark:text-slate-400">Weekly Meal Plans</span>
                <span className="font-bold">
                  {usage.mealPlansThisWeek || 0} / {usage.weeklyPlanLimit ?? '∞'}
                </span>
              </div>
              {usage.weeklyPlanLimit && (
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, ((usage.mealPlansThisWeek || 0) / usage.weeklyPlanLimit) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <div className="flex justify-between pt-1">
              <span className="text-slate-600 dark:text-slate-400">Family Profiles</span>
              <span className="font-bold">
                {usage.familyProfilesCount || 0} / {usage.maxProfiles || 1}
              </span>
            </div>
          </div>

          {isPremium ? (
            <button
              onClick={handleCancel}
              className="w-full py-2 px-4 rounded-xl border border-danger dark:border-danger text-danger dark:text-danger text-xs font-semibold hover:bg-danger/10 dark:hover:bg-danger/10"
            >
              Cancel Premium Subscription
            </button>
          ) : (
            <Link
              to="/pricing"
              className="block text-center text-xs font-semibold text-primary hover:text-primary-dark"
            >
              Compare Free vs Premium →
            </Link>
          )}
        </div>

        {/* Checkout Card */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              {isPremium ? 'Subscription Active' : 'Upgrade to Premium (Rs. 999/mo)'}
            </h3>
          </div>

          {isPremium ? (
            <div className="p-4 rounded-2xl bg-primary-soft dark:bg-primary-soft/40 text-xs text-primary-dark dark:text-primary flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
              <div>
                You have unlimited AI recommendations, unlimited weekly meal plans, WhatsApp shopping list export, and up to 4 family profiles.
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300">
                  Select Pakistan Payment Provider
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'mock', label: 'Sandbox Mock' },
                    { id: 'jazzcash', label: 'JazzCash' },
                    { id: 'easypaisa', label: 'Easypaisa' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProvider(p.id)}
                      className={`p-2.5 rounded-xl border text-xs font-semibold transition-all ${
                        provider === p.id
                          ? 'border-primary bg-primary-soft text-primary-dark dark:bg-primary-soft/60 dark:text-primary'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  No real card data is stored. Use <strong>Sandbox Mock</strong> for instant test activation, or test JazzCash/Easypaisa placeholder adapters.
                </p>
              </div>

              <button
                onClick={handleCheckout}
                disabled={checkingOut}
                className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-dark text-white font-semibold text-xs sm:text-sm shadow-md shadow-emerald-600/20 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {checkingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crown className="w-4 h-4" />}
                <span>Activate Premium (Rs. 999)</span>
              </button>
            </>
          )}
        </div>
      </div>
        </>
      )}

      {/* Family Profiles Section */}
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              Family Profiles ({familyProfiles.length} / {usage.maxProfiles || 4})
            </h3>
          </div>
          {premiumEnabled && !isPremium && (
            <span className="text-[11px] text-warning font-semibold">
              Free: 1 profile • Premium: up to 4
            </span>
          )}
        </div>

        <form onSubmit={handleAddFamilyMember} className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Family member name (e.g., Ammi, Zain)"
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            />
            <select
              value={memberDiet}
              onChange={(e) => setMemberDiet(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            >
              <option value="Any Diet">Any Diet</option>
              <option value="Halal">Halal</option>
              <option value="Vegetarian">Vegetarian</option>
              <option value="Pescatarian">Pescatarian</option>
              <option value="Vegan">Vegan</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ALLERGY_OPTIONS.map((al) => {
              const active = memberAllergies.includes(al);
              return (
                <button
                  key={al}
                  type="button"
                  onClick={() => toggleMemberAllergy(al)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                    active
                      ? 'border-danger bg-danger/10 text-danger dark:bg-danger/10 dark:text-danger'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {active ? '✓ ' : '+ '}
                  {al}-Free
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={addingMember}
            className="py-2 px-4 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" /> Add Family Member
          </button>
        </form>

        {familyProfiles.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {familyProfiles.map((fp) => (
              <div
                key={fp.id}
                className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2"
              >
                <div className="text-xs">
                  <div className="font-bold text-slate-900 dark:text-white">{fp.name}</div>
                  <div className="text-slate-500">{fp.diet}</div>
                  {fp.allergies?.length > 0 && (
                    <div className="text-danger dark:text-danger mt-1 font-medium">
                      Allergies: {fp.allergies.join(', ')}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => handleDeleteFamilyMember(fp.id)}
                  className="p-1.5 text-slate-400 hover:text-danger rounded-lg"
                  title="Remove member"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
