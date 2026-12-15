import React, { useEffect, useState } from 'react';
import { Shield, Download, Loader2, Ban, CheckCircle2, KeyRound } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';

export default function AdminPage() {
  const [orgs, setOrgs] = useState([]);
  const [stores, setStores] = useState([]);
  const [brands, setBrands] = useState([]);
  const [brandProducts, setBrandProducts] = useState([]);
  const [newProdBrandId, setNewProdBrandId] = useState('khaadi');
  const [newProdCatalogId, setNewProdCatalogId] = useState('');
  const [newProdTitle, setNewProdTitle] = useState('');
  const [newProdUrl, setNewProdUrl] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [agencies, setAgencies] = useState([]);
  const [agencyStats, setAgencyStats] = useState({});
  const [newAgencyId, setNewAgencyId] = useState('');
  const [newAgencyName, setNewAgencyName] = useState('');
  const [newAgencyWa, setNewAgencyWa] = useState('');
  const [newAgencyRegions, setNewAgencyRegions] = useState('Hunza, Skardu');
  const [loading, setLoading] = useState(true);
  const { success, error } = useToast();

  const loadOrgs = async () => {
    try {
      const [orgsRes, storesRes, brandsRes, agenciesRes] = await Promise.all([
        apiRequest('/api/admin/orgs'),
        apiRequest('/api/admin/stores').catch(() => ({ stores: [] })),
        apiRequest('/api/admin/brands').catch(() => ({ brands: [], products: [] })),
        apiRequest('/api/admin/agencies').catch(() => ({ agencies: [], analytics: {} })),
      ]);
      setOrgs(orgsRes?.orgs || []);
      setStores(storesRes?.stores || []);
      setBrands(brandsRes?.brands || []);
      setBrandProducts(brandsRes?.products || []);
      setAgencies(agenciesRes?.agencies || []);
      setAgencyStats(agenciesRes?.analytics || {});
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
        <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
        <p className="text-sm text-slate-500">Loading platform admin...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Shield className="w-6 h-6 text-danger" />
            Platform Super-Admin
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Monitor all B2B organizations, API usage, suspend/enable tenants or keys, and export billing CSV.
          </p>
        </div>

        <a
          href="/api/admin/usage/export"
          className="py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold flex items-center gap-2 self-start sm:self-auto"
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
                          ? 'bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary'
                          : 'bg-danger/10 text-danger dark:bg-danger/10 dark:text-danger'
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
                      ? 'bg-danger/10 text-danger hover:bg-danger/10 dark:bg-danger/10 dark:text-danger'
                      : 'bg-primary-soft text-primary-dark hover:bg-primary-soft dark:bg-primary-soft/40 dark:text-primary'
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
                            k.status === 'active' ? 'text-danger hover:bg-danger/10' : 'text-primary hover:bg-primary-soft'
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
                        ? 'bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary'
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

      {/* Fashion Brands & Exact Product Links Config */}
      {brands.length > 0 && (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Pakistani Fashion Brands ({brands.length})
            </h3>
            <p className="text-xs text-slate-500">
              Enable, verify, edit search URL templates, and test outbound links.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {brands.map((b) => (
              <div key={b.id} className="px-6 py-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-sm">{b.name}</span>
                    <span className="ml-2 text-xs text-slate-500">
                      ({b.priceTier} • {(b.gendersServed || []).join(', ')})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const testUrl = String(b.searchUrlTemplate || b.websiteUrl || '').replace(
                          /\{query\}/g,
                          encodeURIComponent('kurta')
                        );
                        if (testUrl) window.open(testUrl, '_blank', 'noopener,noreferrer');
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Test link
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiRequest(`/api/admin/brands/${b.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ verified: !b.verified }),
                          });
                          setBrands(res?.brands || brands);
                          success(`${b.name} marked ${!b.verified ? 'verified' : 'unverified'}.`);
                        } catch (err) {
                          error(err.message || 'Update failed.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        b.verified
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {b.verified ? 'Verified' : 'Unverified'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiRequest(`/api/admin/brands/${b.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ enabled: !b.enabled }),
                          });
                          setBrands(res?.brands || brands);
                          success(`${b.name} ${!b.enabled ? 'enabled' : 'disabled'}.`);
                        } catch (err) {
                          error(err.message || 'Update failed.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        b.enabled
                          ? 'bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {b.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  defaultValue={b.searchUrlTemplate}
                  onBlur={async (e) => {
                    const nextTpl = e.target.value.trim();
                    if (!nextTpl || nextTpl === b.searchUrlTemplate) return;
                    try {
                      const res = await apiRequest(`/api/admin/brands/${b.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ searchUrlTemplate: nextTpl }),
                      });
                      setBrands(res?.brands || brands);
                      success(`Updated search URL for ${b.name}.`);
                    } catch (err) {
                      error(err.message || 'Invalid URL template.');
                    }
                  }}
                  aria-label={`${b.name} search URL template`}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                />
              </div>
            ))}
          </div>

          {/* Approved Exact Products */}
          <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <h4 className="font-bold text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Approved Exact Products ({brandProducts.length})
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <select
                value={newProdBrandId}
                onChange={(e) => setNewProdBrandId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
              <input
                type="text"
                value={newProdCatalogId}
                onChange={(e) => setNewProdCatalogId(e.target.value)}
                placeholder="catalogItemId"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <input
                type="text"
                value={newProdTitle}
                onChange={(e) => setNewProdTitle(e.target.value)}
                placeholder="Product title"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <input
                type="url"
                value={newProdUrl}
                onChange={(e) => setNewProdUrl(e.target.value)}
                placeholder="https://brand.pk/item"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder="Rs. 4,500"
                  className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiRequest('/api/admin/brand-products', {
                        method: 'POST',
                        body: JSON.stringify({
                          brandId: newProdBrandId,
                          catalogItemId: newProdCatalogId,
                          title: newProdTitle,
                          productUrl: newProdUrl,
                          priceRange: newProdPrice,
                          status: 'approved',
                        }),
                      });
                      setBrandProducts(res?.products || []);
                      setNewProdCatalogId('');
                      setNewProdTitle('');
                      setNewProdUrl('');
                      setNewProdPrice('');
                      success('Approved product link saved.');
                    } catch (err) {
                      error(err.message || 'Could not save product.');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            </div>
            {brandProducts.length > 0 && (
              <div className="space-y-1.5">
                {brandProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800">
                    <span className="truncate">
                      <strong>{p.brandId}</strong> • {p.catalogItemId} — {p.title} ({p.priceRange || 'N/A'})
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiRequest(`/api/admin/brand-products/${p.id}`, { method: 'DELETE' });
                        setBrandProducts(res?.products || []);
                      }}
                      className="text-danger font-semibold ml-2"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Travel Agencies & Lead Analytics */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Travel Agencies &amp; Lead Analytics ({agencies.length})
            </h3>
            <p className="text-xs text-slate-500">
              Verify, enable/disable, mark sponsored, track views/clicks/inquiries, and export leads.
            </p>
          </div>
          <a
            href="/api/admin/agencies/leads/export"
            className="px-3 py-1.5 rounded-xl bg-travel text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export Leads CSV
          </a>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {agencies.map((ag) => {
            const st = agencyStats[ag.id] || { views: 0, clicks: 0, inquiries: 0 };
            return (
              <div key={ag.id} className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">
                    {ag.name}
                    {ag.exampleOnly && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]">exampleOnly</span>
                    )}
                  </div>
                  <div className="text-slate-500">
                    {(ag.regionsServed || []).join(', ')} • Views: {st.views} • Clicks: {st.clicks} • Inquiries: {st.inquiries}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = ag.verificationStatus === 'verified' ? 'unverified' : 'verified';
                      const res = await apiRequest(`/api/admin/agencies/${ag.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ verificationStatus: next }),
                      });
                      setAgencies(res?.agencies || agencies);
                      success(`${ag.name} marked ${next}.`);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      ag.verificationStatus === 'verified'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {ag.verificationStatus === 'verified' ? 'Verified' : 'Unverified'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest(`/api/admin/agencies/${ag.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ sponsored: !ag.sponsored }),
                      });
                      setAgencies(res?.agencies || agencies);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      ag.sponsored ? 'bg-amber-200 text-amber-900' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {ag.sponsored ? 'Sponsored' : 'Standard'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest(`/api/admin/agencies/${ag.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ enabled: !ag.enabled }),
                      });
                      setAgencies(res?.agencies || agencies);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      ag.enabled ? 'bg-primary-soft text-primary-dark' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {ag.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            type="text"
            value={newAgencyId}
            onChange={(e) => setNewAgencyId(e.target.value)}
            placeholder="agency-id"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
          <input
            type="text"
            value={newAgencyName}
            onChange={(e) => setNewAgencyName(e.target.value)}
            placeholder="Agency Name"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
          <input
            type="text"
            value={newAgencyWa}
            onChange={(e) => setNewAgencyWa(e.target.value)}
            placeholder="+923001234567"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
          <input
            type="text"
            value={newAgencyRegions}
            onChange={(e) => setNewAgencyRegions(e.target.value)}
            placeholder="Hunza, Skardu"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await apiRequest('/api/admin/agencies', {
                  method: 'POST',
                  body: JSON.stringify({
                    id: newAgencyId,
                    name: newAgencyName,
                    whatsappNumber: newAgencyWa,
                    regionsServed: newAgencyRegions.split(',').map((s) => s.trim()).filter(Boolean),
                    specialties: ['family', 'adventure'],
                  }),
                });
                setAgencies(res?.agencies || agencies);
                setNewAgencyId('');
                setNewAgencyName('');
                setNewAgencyWa('');
                success('Travel agency added.');
              } catch (err) {
                error(err.message || 'Could not add agency.');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-travel text-white text-xs font-semibold"
          >
            Add Agency
          </button>
        </div>
      </div>
    </div>
  );
}
