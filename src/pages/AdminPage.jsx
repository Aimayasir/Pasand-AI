import React, { useEffect, useState } from 'react';
import { Shield, Download, Loader2, Ban, CheckCircle2, KeyRound } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';

export default function AdminPage() {
  const [orgs, setOrgs] = useState([]);
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const { success, error } = useToast();

  const loadOrgs = async () => {
    try {
      const [orgsRes, storesRes] = await Promise.all([
        apiRequest('/api/admin/orgs'),
        apiRequest('/api/admin/stores').catch(() => ({ stores: [] })),
      ]);
      setOrgs(orgsRes?.orgs || []);
      setStores(storesRes?.stores || []);
    } catch (err) {
      error(err.message || 'Could not load super-admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrgs();
  }, []);

  const toggleOrgStatus = async (org) => {
    const nextStatus = org.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await apiRequest(`/api/admin/orgs/${org.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setOrgs(res?.orgs || []);
      success(`Organization "${org.name}" marked ${nextStatus}.`);
    } catch (err) {
      error(err.message || 'Failed to update organization status.');
    }
  };

  const toggleKeyStatus = async (key) => {
    const nextStatus = key.status === 'active' ? 'revoked' : 'active';
    try {
      const res = await apiRequest(`/api/admin/keys/${key.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setOrgs(res?.orgs || []);
      success(`Key ${key.keyPrefix} marked ${nextStatus}.`);
    } catch (err) {
      error(err.message || 'Failed to update key status.');
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
        <p className="text-sm text-slate-500">Loading platform admin...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Shield className="w-6 h-6 text-rose-600" />
            Platform Super-Admin
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Monitor all B2B organizations, API usage, suspend/enable tenants or keys, and export billing CSV.
          </p>
        </div>

        <a
          href="/api/admin/usage/export"
          className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 self-start sm:self-auto"
        >
          <Download className="w-4 h-4" /> Export Usage CSV
        </a>
      </div>

      {orgs.length === 0 ? (
        <div className="p-10 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          No B2B organizations created yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orgs.map((org) => (
            <div
              key={org.id}
              className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">{org.name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        org.status === 'active'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {org.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Industry: <span className="capitalize">{org.industry}</span> • Plan:{' '}
                    <strong>{org.plan?.name}</strong> (Rs. {org.plan?.pricePkr?.toLocaleString()}/mo) • Usage:{' '}
                    <strong>{org.requestsThisMonth}</strong> / {org.plan?.monthlyQuota?.toLocaleString()} calls
                  </div>
                </div>

                <button
                  onClick={() => toggleOrgStatus(org)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto ${
                    org.status === 'active'
                      ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                  }`}
                >
                  {org.status === 'active' ? (
                    <>
                      <Ban className="w-3.5 h-3.5" /> Suspend Org
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Enable Org
                    </>
                  )}
                </button>
              </div>

              {org.keys?.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5" /> API Keys
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {org.keys.map((k) => (
                      <div
                        key={k.id}
                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-semibold">{k.name}</span>{' '}
                          <span className="font-mono text-slate-500">({k.keyPrefix})</span>
                        </div>
                        <button
                          onClick={() => toggleKeyStatus(k)}
                          className={`px-2 py-1 rounded text-[11px] font-semibold ${
                            k.status === 'active' ? 'text-rose-600 hover:bg-rose-50' : 'text-emerald-600 hover:bg-emerald-50'
                          }`}
                        >
                          {k.status === 'active' ? 'Revoke' : 'Re-enable'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Grocery Stores Config */}
      {stores.length > 0 && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-4">
          <h3 className="font-bold text-base text-slate-900 dark:text-white">
            Grocery Stores Config
          </h3>
          <div className="space-y-3">
            {stores.map((st) => (
              <div
                key={st.id}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm">{st.name}</span>{' '}
                    <span className="text-xs text-slate-500">({st.type})</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiRequest(`/api/admin/stores/${st.id}`, {
                          method: 'PUT',
                          body: JSON.stringify({ enabled: !st.enabled }),
                        });
                        setStores(res?.stores || stores);
                        success(`${st.name} ${!st.enabled ? 'enabled' : 'disabled'}.`);
                      } catch (err) {
                        error(err.message || 'Update failed.');
                      }
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                      st.enabled
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {st.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
                <input
                  type="text"
                  defaultValue={st.searchUrlTemplate}
                  onBlur={async (e) => {
                    const nextTpl = e.target.value.trim();
                    if (!nextTpl || nextTpl === st.searchUrlTemplate) return;
                    try {
                      const res = await apiRequest(`/api/admin/stores/${st.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({ searchUrlTemplate: nextTpl }),
                      });
                      setStores(res?.stores || stores);
                      success(`Updated search URL for ${st.name}.`);
                    } catch (err) {
                      error(err.message || 'Invalid URL template.');
                    }
                  }}
                  aria-label={`${st.name} search URL template`}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
