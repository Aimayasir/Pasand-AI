import React, { useEffect, useState, useRef } from 'react';
import Chart from 'chart.js/auto';
import {
  Building2,
  KeyRound,
  Database,
  Activity,
  Code2,
  CreditCard,
  Users,
  BookOpen,
  Plus,
  Trash2,
  RefreshCw,
  Copy,
  Check,
  Loader2,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

const TABS = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'getting-started', label: 'Getting Started', icon: BookOpen },
  { id: 'keys', label: 'API Keys', icon: KeyRound },
  { id: 'logs', label: 'Usage Logs', icon: Activity },
  { id: 'catalog', label: 'Catalog Manager', icon: Database },
  { id: 'widget', label: 'Widget Settings', icon: Code2 },
  { id: 'billing', label: 'Billing / Plan', icon: CreditCard },
  { id: 'team', label: 'Team Members', icon: Users },
];

export default function B2BPortalPage() {
  const { premiumEnabled } = useAuth();
  const { isDark } = useTheme();
  const { success, error, info } = useToast();

  const [orgs, setOrgs] = useState([]);
  const [plans, setPlans] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState(null);
  const [overview, setOverview] = useState(null);
  const [agencyPortal, setAgencyPortal] = useState({ agencies: [], leads: [] });
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);

  // Create Org form
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgIndustry, setNewOrgIndustry] = useState('recipes');
  const [newOrgPlan, setNewOrgPlan] = useState('starter');
  const [creatingOrg, setCreatingOrg] = useState(false);

  // API Key creation / one-time secret display
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);

  // Usage log filters
  const [logStatus, setLogStatus] = useState('');
  const [logDate, setLogDate] = useState('');

  // Catalog upload
  const [catalogFormat, setCatalogFormat] = useState('csv');
  const [catalogRaw, setCatalogRaw] = useState(
    'title,category,description,pricePkr,tags\nSpecial Chicken Karahi,recipes,Fresh tomato and ginger wok karahi,1450,spicy|dinner\nPeshawari Chapli Kabab,recipes,Spiced minced beef patties,950,bbq|peshawari'
  );
  const [catalogPreview, setCatalogPreview] = useState(null);
  const [catalogItems, setCatalogItems] = useState([]);

  // Widget & domain settings
  const [widgetColor, setWidgetColor] = useState('#10b981');
  const [widgetLogo, setWidgetLogo] = useState('');
  const [widgetLang, setWidgetLang] = useState('en');
  const [widgetCategory, setWidgetCategory] = useState('recipes');
  const [widgetTitle, setWidgetTitle] = useState('');
  const [allowedDomainsText, setAllowedDomainsText] = useState('');
  const [fallbackToPublic, setFallbackToPublic] = useState(true);

  // Team member invite
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('viewer');

  const chartRef = useRef(null);
  const chartInstance = useRef(null);

  const loadOrgsAndPlans = async () => {
    try {
      const [orgsRes, plansRes] = await Promise.all([
        apiRequest('/api/b2b/orgs'),
        apiRequest('/api/b2b/plans'),
      ]);
      const list = orgsRes?.orgs || [];
      setOrgs(list);
      setPlans(plansRes?.plans || []);
      if (list.length > 0 && !selectedOrgId) {
        setSelectedOrgId(list[0].id);
      }
    } catch (err) {
      error(err.message || 'Failed to load B2B organizations.');
    } finally {
      setLoading(false);
    }
  };

  const loadOverview = async (orgId, statusFilter = logStatus, dateFilter = logDate) => {
    if (!orgId) return;
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (dateFilter) qs.set('date', dateFilter);
      const [ov, cat] = await Promise.all([
        apiRequest(`/api/b2b/orgs/${orgId}/overview?${qs.toString()}`),
        apiRequest(`/api/b2b/orgs/${orgId}/catalog`),
      ]);
      setOverview(ov);
      setCatalogItems(cat?.items || []);

      const org = ov.org;
      if (org) {
        setWidgetColor(org.widgetConfig?.primaryColor || '#10b981');
        setWidgetLogo(org.widgetConfig?.logoUrl || '');
        setWidgetLang(org.widgetConfig?.language || 'en');
        setWidgetCategory(org.widgetConfig?.category || org.industry || 'recipes');
        setWidgetTitle(org.widgetConfig?.title || `${org.name} AI`);
        setAllowedDomainsText((org.allowedDomains || []).join(', '));
        setFallbackToPublic(org.fallbackToPublic !== false);
        if (org.industry === 'travel') {
          apiRequest('/api/travel/agency-portal')
            .then((res) => setAgencyPortal({ agencies: res?.agencies || [], leads: res?.leads || [] }))
            .catch(() => {});
        }
      }
    } catch (err) {
      error(err.message || 'Could not load organization overview.');
    }
  };

  useEffect(() => {
    loadOrgsAndPlans();
  }, []);

  useEffect(() => {
    if (selectedOrgId) {
      loadOverview(selectedOrgId);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    if (activeTab !== 'overview' || !overview?.stats?.dailySeries || !chartRef.current) return;
    if (chartInstance.current) chartInstance.current.destroy();

    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)';

    chartInstance.current = new Chart(chartRef.current, {
      type: 'line',
      data: {
        labels: overview.stats.dailySeries.map((d) => d.date.slice(5)),
        datasets: [
          {
            label: 'API Requests',
            data: overview.stats.dailySeries.map((d) => d.count),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            fill: true,
            tension: 0.35,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: gridColor }, ticks: { color: textColor, font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, stepSize: 1 } },
        },
      },
    });

    return () => {
      if (chartInstance.current) chartInstance.current.destroy();
    };
  }, [activeTab, overview, isDark]);

  const handleCreateOrg = async (e) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    try {
      const res = await apiRequest('/api/b2b/orgs', {
        method: 'POST',
        body: JSON.stringify({
          name: newOrgName.trim(),
          industry: newOrgIndustry,
          planId: newOrgPlan,
        }),
      });
      setNewOrgName('');
      success(`Organization "${res.org.name}" created!`);
      await loadOrgsAndPlans();
      setSelectedOrgId(res.org.id);
    } catch (err) {
      error(err.message || 'Could not create organization.');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    if (!newKeyName.trim() || !selectedOrgId) return;
    try {
      const res = await apiRequest(`/api/b2b/orgs/${selectedOrgId}/keys`, {
        method: 'POST',
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      setRevealedKey(res.plainKey || '');
      setNewKeyName('');
      success('API key created! Copy it now — it will not be shown again.');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Could not create API key.');
    }
  };

  const handleRotateKey = async (keyId) => {
    try {
      const res = await apiRequest(`/api/b2b/orgs/${selectedOrgId}/keys/${keyId}/rotate`, {
        method: 'POST',
      });
      setRevealedKey(res.plainKey || '');
      success('API key rotated! Copy the new secret key now.');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Failed to rotate API key.');
    }
  };

  const handleRevokeKey = async (keyId) => {
    try {
      await apiRequest(`/api/b2b/orgs/${selectedOrgId}/keys/${keyId}`, { method: 'DELETE' });
      info('API key revoked.');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Failed to revoke key.');
    }
  };

  const handlePreviewCatalog = async () => {
    try {
      const res = await apiRequest(`/api/b2b/orgs/${selectedOrgId}/catalog/preview`, {
        method: 'POST',
        body: JSON.stringify({ format: catalogFormat, raw: catalogRaw }),
      });
      setCatalogPreview(res);
      success(`Preview ready: ${res.totalValid} valid item(s)`);
    } catch (err) {
      error(err.message || 'Preview failed.');
    }
  };

  const handleImportCatalog = async () => {
    try {
      const res = await apiRequest(`/api/b2b/orgs/${selectedOrgId}/catalog/import`, {
        method: 'POST',
        body: JSON.stringify({ format: catalogFormat, raw: catalogRaw }),
      });
      setCatalogPreview(null);
      setCatalogItems(res.items || []);
      success(`Imported & embedded ${res.importedCount} item(s)!`);
    } catch (err) {
      error(err.message || 'Catalog import failed.');
    }
  };

  const handleDeleteCatalogItem = async (itemId) => {
    try {
      await apiRequest(`/api/b2b/orgs/${selectedOrgId}/catalog/${itemId}`, { method: 'DELETE' });
      setCatalogItems((prev) => prev.filter((i) => i.id !== itemId));
      info('Catalog item deleted.');
    } catch (err) {
      error(err.message || 'Failed to delete item.');
    }
  };

  const handleSaveSettings = async (customPatch = {}) => {
    try {
      const domains = allowedDomainsText
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);

      await apiRequest(`/api/b2b/orgs/${selectedOrgId}/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          allowedDomains: domains,
          fallbackToPublic,
          widgetConfig: {
            primaryColor: widgetColor,
            logoUrl: widgetLogo,
            language: widgetLang,
            category: widgetCategory,
            title: widgetTitle,
          },
          ...customPatch,
        }),
      });
      success('Organization settings saved!');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Failed to save settings.');
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      await apiRequest(`/api/b2b/orgs/${selectedOrgId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      setInviteEmail('');
      success('Team member added!');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Could not add team member.');
    }
  };

  const handleRemoveMember = async (memberId) => {
    try {
      await apiRequest(`/api/b2b/orgs/${selectedOrgId}/members/${memberId}`, {
        method: 'DELETE',
      });
      info('Member removed.');
      await loadOverview(selectedOrgId);
    } catch (err) {
      error(err.message || 'Could not remove member.');
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
        <p className="text-sm text-slate-500">Loading B2B Developer Portal...</p>
      </div>
    );
  }

  const org = overview?.org;
  const stats = overview?.stats || {};
  const originBase = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Org Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-primary" />
            B2B Business Portal
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Multi-tenant API keys, BYO catalog embeddings, embeddable widget, and usage analytics.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {orgs.length > 0 && (
            <select
              value={selectedOrgId || ''}
              onChange={(e) => setSelectedOrgId(Number(e.target.value))}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold"
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.plan?.name})
                </option>
              ))}
            </select>
          )}
          <a
            href="/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Swagger Docs <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Create Organization Box (if none or to add another) */}
      {orgs.length === 0 ? (
        <form
          onSubmit={handleCreateOrg}
          className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 max-w-xl"
        >
          <h3 className="font-bold text-base text-slate-900 dark:text-white">
            Create Your Business Organization
          </h3>
          <p className="text-xs text-slate-500">
            Register your restaurant, food platform, fashion brand, or travel agency to get API keys and an embeddable widget.
          </p>
          <input
            type="text"
            required
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            placeholder="Organization Name (e.g. Salt'n Pepper Lahore)"
            className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={newOrgIndustry}
              onChange={(e) => setNewOrgIndustry(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            >
              <option value="recipes">Food / Restaurant</option>
              <option value="fashion">Fashion Brand</option>
              <option value="travel">Travel Agency</option>
            </select>
            <select
              value={newOrgPlan}
              onChange={(e) => setNewOrgPlan(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
            >
              <option value="starter">{premiumEnabled ? 'Starter (Rs. 4,999/mo)' : 'Starter (Contact us)'}</option>
              <option value="business">{premiumEnabled ? 'Business (Rs. 19,999/mo)' : 'Business (Contact us)'}</option>
              <option value="enterprise">{premiumEnabled ? 'Enterprise (Rs. 59,999/mo)' : 'Enterprise (Contact us)'}</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={creatingOrg}
            className="py-2.5 px-5 rounded-xl bg-primary hover:bg-primary-dark text-white font-semibold text-sm flex items-center gap-2"
          >
            {creatingOrg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Create Organization
          </button>
        </form>
      ) : (
        <>
          {/* Sub-navigation Tabs */}
          <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    activeTab === t.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* TAB: OVERVIEW */}
          {activeTab === 'overview' && org && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 uppercase font-semibold">Requests Today</div>
                  <div className="text-2xl font-bold mt-1">{stats.requestsToday || 0}</div>
                </div>
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 uppercase font-semibold">Monthly Quota</div>
                  <div className="text-2xl font-bold mt-1">
                    {stats.requestsThisMonth || 0} / {(org.plan?.monthlyQuota || 5000).toLocaleString()}
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 uppercase font-semibold">Error Rate</div>
                  <div className="text-2xl font-bold mt-1">{stats.errorRate || 0}%</div>
                </div>
                <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 uppercase font-semibold">Avg Latency</div>
                  <div className="text-2xl font-bold mt-1">{stats.avgLatencyMs || 0} ms</div>
                </div>
              </div>

              <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h3 className="font-bold text-sm mb-4">7-Day API Traffic</h3>
                <div className="h-56">
                  <canvas ref={chartRef} />
                </div>
              </div>

              {org.industry === 'travel' && (
                <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm">Travel Agency Leads ({agencyPortal.leads.length})</h3>
                    <span className="text-xs text-slate-500">
                      Linked Agencies: {agencyPortal.agencies.map((a) => a.name).join(', ') || 'None'}
                    </span>
                  </div>
                  {agencyPortal.leads.length === 0 ? (
                    <p className="text-xs text-slate-500">No quote inquiries received for your travel agency yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {agencyPortal.leads.map((lead) => (
                        <div key={lead.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold">
                              {lead.details?.name} ({lead.details?.phone}) — {lead.details?.destination || lead.itineraryId}
                            </div>
                            <div className="text-slate-500">
                              {lead.details?.travelers || 2} travelers • {lead.details?.preferredDates || 'Flexible'} • {lead.details?.notes || 'No notes'}
                            </div>
                          </div>
                          <select
                            value={lead.status}
                            onChange={async (e) => {
                              const nextStatus = e.target.value;
                              try {
                                await apiRequest(`/api/travel/agency-portal/leads/${lead.id}/status`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: nextStatus }),
                                });
                                setAgencyPortal((prev) => ({
                                  ...prev,
                                  leads: prev.leads.map((l) => (l.id === lead.id ? { ...l, status: nextStatus } : l)),
                                }));
                                success(`Lead marked ${nextStatus}.`);
                              } catch (err) {
                                error(err.message || 'Could not update lead status.');
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                          >
                            <option value="new">New</option>
                            <option value="contacted">Contacted</option>
                            <option value="closed">Closed</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB: GETTING STARTED */}
          {activeTab === 'getting-started' && org && (
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
              <h3 className="font-bold text-base">Getting Started with {org.name}</h3>
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-300">1. Call the REST API (`/api/v1/recommend`):</p>
                <pre className="p-4 rounded-xl bg-slate-950 text-primary overflow-x-auto text-[11px]">
{`curl -X POST ${originBase}/api/v1/recommend \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{"category":"${org.industry}","freeText":"spicy chicken","language":"en"}'`}
                </pre>
              </div>
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-slate-700 dark:text-slate-300">2. Paste the Embeddable Widget into your website:</p>
                <pre className="p-4 rounded-xl bg-slate-950 text-primary overflow-x-auto text-[11px]">
{`<script src="${originBase}/widget.js" data-key="${org.widgetKey}"></script>`}
                </pre>
              </div>
              <a
                href="/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold"
              >
                Open Interactive Swagger UI (/docs) <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* TAB: API KEYS */}
          {activeTab === 'keys' && (
            <div className="space-y-4">
              {revealedKey && (
                <div className="p-4 rounded-2xl bg-accent-soft dark:bg-accent-soft border border-amber-300 dark:border-amber-800 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4" />
                    Save this secret API key now — it will never be shown again!
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 p-2.5 rounded-xl bg-white dark:bg-slate-900 font-mono text-xs break-all border">
                      {revealedKey}
                    </code>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(revealedKey);
                        setCopiedKey(true);
                        setTimeout(() => setCopiedKey(false), 2000);
                      }}
                      className="p-2.5 rounded-xl bg-primary text-white"
                    >
                      {copiedKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateKey} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g. Production Backend)"
                  className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Create Key
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {(overview?.keys || []).map((k) => (
                  <div key={k.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{k.name}</div>
                      <div className="font-mono text-slate-500 mt-0.5">
                        {k.keyPrefix} •{' '}
                        <span className={k.status === 'active' ? 'text-primary font-semibold' : 'text-danger font-semibold'}>
                          {k.status}
                        </span>
                      </div>
                    </div>
                    {k.status === 'active' && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleRotateKey(k.id)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Rotate
                        </button>
                        <button
                          onClick={() => handleRevokeKey(k.id)}
                          className="px-3 py-1.5 rounded-lg border border-danger dark:border-danger text-danger hover:bg-danger/10 dark:hover:bg-danger/10"
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: USAGE LOGS */}
          {activeTab === 'logs' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <select
                  value={logStatus}
                  onChange={(e) => {
                    setLogStatus(e.target.value);
                    loadOverview(selectedOrgId, e.target.value, logDate);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="">All Statuses</option>
                  <option value="ok">2xx Success</option>
                  <option value="error">4xx / 5xx Errors</option>
                </select>
                <input
                  type="date"
                  value={logDate}
                  onChange={(e) => {
                    setLogDate(e.target.value);
                    loadOverview(selectedOrgId, logStatus, e.target.value);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="p-3">Time</th>
                      <th className="p-3">Endpoint</th>
                      <th className="p-3">Key</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(stats.logs || []).map((log) => (
                      <tr key={log.id}>
                        <td className="p-3 text-slate-500">{log.createdAt}</td>
                        <td className="p-3 font-mono">{log.endpoint}</td>
                        <td className="p-3 font-mono">{log.keyPrefix}</td>
                        <td className="p-3 font-bold">
                          <span className={log.statusCode >= 400 ? 'text-danger' : 'text-primary'}>
                            {log.statusCode}
                          </span>
                        </td>
                        <td className="p-3">{log.latencyMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: CATALOG MANAGER */}
          {activeTab === 'catalog' && (
            <div className="space-y-5">
              <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm">Upload CSV or JSON Catalog (Tenant-Isolated)</h3>
                  <select
                    value={catalogFormat}
                    onChange={(e) => setCatalogFormat(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  >
                    <option value="csv">CSV</option>
                    <option value="json">JSON</option>
                  </select>
                </div>

                <textarea
                  rows={5}
                  value={catalogRaw}
                  onChange={(e) => setCatalogRaw(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-xs"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={handlePreviewCatalog}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Preview Items
                  </button>
                  <button
                    onClick={handleImportCatalog}
                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold"
                  >
                    Import &amp; Generate Embeddings
                  </button>
                </div>

                {catalogPreview && (
                  <div className="p-3 rounded-xl bg-primary-soft/70 dark:bg-primary-soft/30 text-xs space-y-1">
                    <div className="font-bold">Preview ({catalogPreview.totalValid} valid items):</div>
                    {catalogPreview.preview.map((p, i) => (
                      <div key={i}>
                        • {p.title} ({p.category}) {p.pricePkr ? `— Rs. ${p.pricePkr}` : ''}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {catalogItems.map((item) => (
                  <div key={item.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{item.title}</div>
                      <div className="text-slate-500">
                        {item.category} {item.pricePkr ? `• Rs. ${item.pricePkr}` : ''} • {item.description}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteCatalogItem(item.id)}
                      className="p-1.5 text-slate-400 hover:text-danger"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: WIDGET SETTINGS */}
          {activeTab === 'widget' && org && (
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 max-w-2xl">
              <h3 className="font-bold text-base">Embeddable Widget &amp; Domain Allow-List</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Widget Title</label>
                  <input
                    type="text"
                    value={widgetTitle}
                    onChange={(e) => setWidgetTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Primary Color</label>
                  <input
                    type="color"
                    value={widgetColor}
                    onChange={(e) => setWidgetColor(e.target.value)}
                    className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Default Language</label>
                  <select
                    value={widgetLang}
                    onChange={(e) => setWidgetLang(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="en">English (LTR)</option>
                    <option value="ur">Urdu (RTL)</option>
                    <option value="hinglish">Hinglish (LTR)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Category</label>
                  <select
                    value={widgetCategory}
                    onChange={(e) => setWidgetCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="recipes">Recipes</option>
                    <option value="fashion">Fashion</option>
                    <option value="travel">Travel</option>
                  </select>
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-semibold mb-1">Logo URL (Optional)</label>
                <input
                  type="text"
                  value={widgetLogo}
                  onChange={(e) => setWidgetLogo(e.target.value)}
                  placeholder="https://example.com/logo.png"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="text-xs">
                <label className="block font-semibold mb-1">Allowed Domains (comma-separated, leave blank to allow any)</label>
                <input
                  type="text"
                  value={allowedDomainsText}
                  onChange={(e) => setAllowedDomainsText(e.target.value)}
                  placeholder="myshop.pk, localhost"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={fallbackToPublic}
                  onChange={(e) => setFallbackToPublic(e.target.checked)}
                />
                Fallback to public Pakistani dataset when catalog has no matches
              </label>

              <button
                onClick={() => handleSaveSettings()}
                className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold"
              >
                Save Widget &amp; Domain Settings
              </button>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="font-semibold mb-1">Public Widget Embed Code (Key: {org.widgetKey}):</div>
                <pre className="p-3 rounded-xl bg-slate-950 text-primary overflow-x-auto text-[11px]">
{`<script src="${originBase}/widget.js" data-key="${org.widgetKey}"></script>`}
                </pre>
              </div>
            </div>
          )}

          {/* TAB: BILLING / PLAN */}
          {activeTab === 'billing' && org && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {plans.map((p) => {
                const isCurrent = org.planId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`p-5 rounded-3xl border flex flex-col justify-between space-y-4 ${
                      isCurrent
                        ? 'border-primary bg-primary-soft/40 dark:bg-primary-soft/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="space-y-2">
                      <h4 className="font-bold text-base">{p.name}</h4>
                      <div className="text-2xl font-extrabold">
                        {premiumEnabled ? `Rs. ${p.pricePkr.toLocaleString()}/mo` : 'Contact us'}
                      </div>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                        {p.features.map((f, i) => (
                          <li key={i}>✓ {f}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      disabled={isCurrent}
                      onClick={() => handleSaveSettings({ planId: p.id })}
                      className="w-full py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {isCurrent ? 'Current Plan' : `Switch to ${p.name}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB: TEAM MEMBERS */}
          {activeTab === 'team' && (
            <div className="space-y-4 max-w-2xl">
              <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Registered user email"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="viewer">Viewer</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-semibold"
                >
                  Add Member
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {(overview?.members || []).map((m) => (
                  <div key={m.id} className="p-4 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold">{m.name}</div>
                      <div className="text-slate-500">
                        {m.email} • <span className="uppercase font-semibold">{m.role}</span>
                      </div>
                    </div>
                    {m.role !== 'owner' && (
                      <button
                        onClick={() => handleRemoveMember(m.id)}
                        className="p-1.5 text-slate-400 hover:text-danger"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
