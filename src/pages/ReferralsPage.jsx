import React, { useState, useEffect } from 'react';
import { Gift, Copy, MessageCircle, Users, CheckCircle2, Award, Loader2 } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function ReferralsPage() {
  const { premiumEnabled } = useAuth();
  const { success, error } = useToast();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/referrals')
      .then((data) => setStats(data))
      .catch((err) => error(err.message || 'Could not load referral details.'))
      .finally(() => setLoading(false));
  }, [error]);

  const code = stats?.code || '';
  const referralLink = code ? `${window.location.origin}/register?ref=${code}` : '';
  const maxRewards = stats?.maxRewards || 10;
  const rewarded = stats?.rewardedCount || 0;
  const pct = Math.min(100, Math.round((rewarded / maxRewards) * 100));

  const copyLink = async () => {
    if (!referralLink) return;
    await navigator.clipboard.writeText(referralLink);
    success('Referral link copied!');
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(
    premiumEnabled
      ? `Join me on Pasand AI (Aap ki pasand, AI ki samajh) and get 7 days of Premium free! Sign up with my link: ${referralLink}`
      : `Join me on Pasand AI (Aap ki pasand, AI ki samajh) — completely free during beta! Sign up with my link: ${referralLink}`
  )}`;

  return (
    <div className="space-y-6 pb-12 max-w-4xl">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
          <Gift className="w-6 h-6 text-primary" />
          {premiumEnabled ? 'Invite Friends & Earn Premium' : 'Invite Friends & Earn Early Supporter Badge'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {premiumEnabled
            ? 'Share Pasand AI with friends. When they complete onboarding and generate their first recommendation, you both get 7 days of Premium!'
            : 'Share Pasand AI with friends during beta. When they complete onboarding and generate their first recommendation, you earn your Early Supporter badge!'}
        </p>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-7 h-7 text-primary animate-spin" />
        </div>
      ) : (
        <>
          {/* Referral Link Card */}
          <div className="p-6 rounded-3xl bg-gradient-to-br from-primary to-travel text-white shadow-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-primary-soft">
                Your Referral Code
              </span>
              <span className="px-3 py-1 rounded-full bg-white/20 font-mono font-bold text-sm">
                {code}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                readOnly
                value={referralLink}
                aria-label="Your referral link"
                className="flex-1 px-4 py-2.5 rounded-xl bg-white/15 border border-white/25 text-white text-xs sm:text-sm font-mono focus:outline-none"
              />
              <button
                type="button"
                onClick={copyLink}
                className="px-4 py-2.5 rounded-xl bg-white text-primary-dark hover:bg-primary-soft font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                Copy Link
              </button>
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl bg-green-500 hover:bg-green-400 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </a>
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Users className="w-4 h-4 text-primary" />
                Friends Invited
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {stats?.invitedCount ?? 0}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-primary" />
                Qualified
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {stats?.qualifiedCount ?? 0}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Award className="w-4 h-4 text-warning" />
                {premiumEnabled ? 'Premium Days Earned' : 'Early Supporter'}
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {premiumEnabled
                  ? `${stats?.totalDaysEarned ?? 0} days`
                  : (stats?.qualifiedCount ?? 0) >= 1
                    ? 'Unlocked'
                    : 'Invite 1 friend'}
              </div>
            </div>
          </div>

          {/* Progress Meter */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-700 dark:text-slate-200">
                Reward Progress ({rewarded} / {maxRewards} referrals rewarded)
              </span>
              <span className="text-primary">{pct}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
