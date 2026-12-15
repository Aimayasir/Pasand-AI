import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Lock, AlertTriangle, Save, Loader2, UtensilsCrossed, Shirt, Compass } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { authService } from '../services/authService';
import { apiRequest } from '../services/apiClient';

export default function ProfilePage() {
  const { user, preferences, reloadUser, logout } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('preferences'); // 'preferences' | 'security' | 'danger'
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Preference fields
  const [diet, setDiet] = useState('Halal / All Meat');
  const [spiceLevel, setSpiceLevel] = useState('Medium');
  const [cookingTime, setCookingTime] = useState('30-60 min');
  const [allergies, setAllergies] = useState([]);

  const [fashionGender, setFashionGender] = useState('both');
  const [fashionStyle, setFashionStyle] = useState('Traditional / Fusion');
  const [fashionSize, setFashionSize] = useState('M');
  const [fashionBudget, setFashionBudget] = useState('Mid-range');
  const [preferredBrands, setPreferredBrands] = useState([]);
  const [availableBrands, setAvailableBrands] = useState([]);
  const [travelLeads, setTravelLeads] = useState([]);

  const [travelBudget, setTravelBudget] = useState('Moderate');
  const [travelTripLength, setTravelTripLength] = useState('4-7 days');

  // Grocery & Kiryana settings
  const [groceryCity, setGroceryCity] = useState('Lahore');
  const [preferredStores, setPreferredStores] = useState([]);
  const [availableStores, setAvailableStores] = useState([]);
  const [kiryanaName, setKiryanaName] = useState('');
  const [kiryanaWhatsapp, setKiryanaWhatsapp] = useState('');
  const [analyticsOptOut, setAnalyticsOptOut] = useState(false);

  // Change password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);

  // Delete account fields
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (preferences) {
      if (preferences.food) {
        setDiet(preferences.food.diet || 'Halal / All Meat');
        setSpiceLevel(preferences.food.spiceLevel || 'Medium');
        setCookingTime(preferences.food.cookingTime || preferences.food.preferredCookingTime || '30-60 min');
        const rawAllergies = preferences.food.allergies;
        if (Array.isArray(rawAllergies)) {
          setAllergies(rawAllergies);
        } else if (typeof rawAllergies === 'string' && rawAllergies !== 'None' && rawAllergies.trim()) {
          setAllergies(rawAllergies.split(/[,;]+/).map((s) => s.trim()).filter(Boolean));
        } else {
          setAllergies([]);
        }
      }
      if (preferences.fashion) {
        setFashionGender(preferences.fashion.fashionGender || 'both');
        setFashionStyle(preferences.fashion.style || 'Traditional / Fusion');
        setFashionSize(preferences.fashion.size || 'M');
        setFashionBudget(preferences.fashion.budget || 'Mid-range');
        setPreferredBrands(preferences.fashion.preferredBrands || []);
      }
      if (preferences.travel) {
        setTravelBudget(preferences.travel.budget || 'Moderate');
        setTravelTripLength(preferences.travel.days || preferences.travel.tripLength || '4-7 days');
      }
    }
    apiRequest('/api/shopping-list/stores?city=all')
      .then((res) => {
        if (res?.stores) setAvailableStores(res.stores);
        if (res?.settings) {
          setGroceryCity(res.settings.city || 'Lahore');
          setPreferredStores(res.settings.preferredStores || []);
          setKiryanaName(res.settings.kiryanaName || '');
          setKiryanaWhatsapp(res.settings.kiryanaWhatsapp || '');
          setAnalyticsOptOut(Boolean(res.settings.analyticsOptOut));
        }
      })
      .catch(() => {});
    apiRequest('/api/fashion/brands')
      .then((res) => {
        if (Array.isArray(res?.brands)) setAvailableBrands(res.brands);
      })
      .catch(() => {});
    apiRequest('/api/travel/leads')
      .then((res) => {
        if (Array.isArray(res?.leads)) setTravelLeads(res.leads);
      })
      .catch(() => {});
  }, [preferences]);

  const toggleAllergy = (item) => {
    setAllergies((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item]
    );
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await authService.updateAllPreferences({
        food: {
          diet,
          spiceLevel,
          cookingTime,
          allergies: allergies.length > 0 ? allergies.join(', ') : 'None',
        },
        fashion: {
          fashionGender,
          style: fashionStyle,
          size: fashionSize,
          budget: fashionBudget,
          preferredBrands,
        },
        travel: {
          budget: travelBudget,
          days: travelTripLength,
        },
      });
      await apiRequest('/api/shopping-list/settings', {
        method: 'PUT',
        body: JSON.stringify({
          city: groceryCity,
          preferredStores,
          kiryanaName,
          kiryanaWhatsapp,
          analyticsOptOut,
        }),
      });
      await reloadUser();
      success('Lifestyle preferences updated successfully!');
    } catch (err) {
      error(err.message || 'Failed to update preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      error('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      error('Passwords do not match.');
      return;
    }

    setUpdatingPassword(true);
    try {
      await authService.changePassword({
        currentPassword,
        newPassword,
        confirmNewPassword,
      });
      success('Password successfully changed!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      error(err.message || 'Could not change password.');
    } finally {
      setUpdatingPassword(false);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (deleteConfirmText !== 'DELETE') {
      error('Please type "DELETE" to confirm.');
      return;
    }

    setDeletingAccount(true);
    try {
      await authService.deleteAccount({ password: deletePassword });
      await logout();
      success('Your account and all associated data have been permanently deleted.');
      navigate('/');
    } catch (err) {
      error(err.message || 'Failed to delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 max-w-4xl">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
          <User className="w-6 h-6 text-primary" />
          Profile & Preferences
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Manage your account credentials, AI taste preferences, and data privacy.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-full sm:w-auto self-start">
        <button
          onClick={() => setActiveTab('preferences')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'preferences'
              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          Lifestyle Preferences
        </button>
        <button
          onClick={() => setActiveTab('security')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'security'
              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          Password & Security
        </button>
        <button
          onClick={() => setActiveTab('danger')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'danger'
              ? 'bg-danger text-white shadow-xs'
              : 'text-danger hover:text-danger'
          }`}
        >
          Danger Zone
        </button>
      </div>

      {/* TAB 1: PREFERENCES */}
      {activeTab === 'preferences' && (
        <>
        <form onSubmit={handleSavePreferences} className="space-y-6">
          {/* User Basic Info Card */}
          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-primary to-travel text-white flex items-center justify-center font-bold text-xl shadow-md">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-900 dark:text-white">{user?.name}</h3>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>

          {/* Food preferences */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <UtensilsCrossed className="w-4 h-4 text-primary" />
              Food & Diet Rules
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Diet
                </label>
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Halal / All Meat">Halal / All Meat</option>
                  <option value="Vegetarian">Vegetarian</option>
                  <option value="Pescatarian">Pescatarian</option>
                  <option value="Vegan">Vegan</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Spice Level
                </label>
                <select
                  value={spiceLevel}
                  onChange={(e) => setSpiceLevel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Mild">Mild</option>
                  <option value="Medium">Medium</option>
                  <option value="Hot">Hot</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Max Cooking Time
                </label>
                <select
                  value={cookingTime}
                  onChange={(e) => setCookingTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Under 30 min">Under 30 min</option>
                  <option value="30-60 min">30-60 min</option>
                  <option value="No limit">No limit</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                Allergies to Screen Out
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['Nuts', 'Dairy', 'Gluten', 'Egg', 'Shellfish', 'Soy', 'Fish'].map((item) => {
                  const sel = allergies.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleAllergy(item)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${
                        sel
                          ? 'border-danger bg-danger/10 text-danger dark:bg-danger/10 dark:text-danger'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {sel ? '✓ ' : '+ '}
                      {item} Free
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Fashion preferences */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <Shirt className="w-4 h-4 text-primary" />
              Fashion & Wardrobe
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                Show me outfits for
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { value: 'female', label: 'Women', ur: 'خواتین' },
                  { value: 'male', label: 'Men', ur: 'مرد' },
                  { value: 'both', label: 'Both', ur: 'دونوں' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFashionGender(opt.value)}
                    className={`p-2.5 rounded-xl border text-xs font-medium text-center transition-all ${
                      fashionGender === opt.value
                        ? 'border-primary bg-primary-soft text-primary-dark dark:bg-primary-soft/60 dark:text-primary font-semibold'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                    }`}
                  >
                    {opt.label} <span className="opacity-75" dir="rtl">({opt.ur})</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Aesthetic Style
                </label>
                <select
                  value={fashionStyle}
                  onChange={(e) => setFashionStyle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Casual Smart">Casual Smart</option>
                  <option value="Traditional / Fusion">Traditional / Fusion</option>
                  <option value="Streetwear">Streetwear</option>
                  <option value="Formal / Wedding">Formal / Wedding</option>
                  <option value="Minimalist & Modest">Minimalist & Modest</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Size
                </label>
                <select
                  value={fashionSize}
                  onChange={(e) => setFashionSize(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  {['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Budget
                </label>
                <select
                  value={fashionBudget}
                  onChange={(e) => setFashionBudget(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Budget">Budget</option>
                  <option value="Mid-range">Mid-range</option>
                  <option value="Premium">Premium</option>
                </select>
              </div>
            </div>

            {availableBrands.length > 0 && (
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-2">
                  My Preferred Brands
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {availableBrands.map((b) => {
                    const active = preferredBrands.includes(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          setPreferredBrands((prev) =>
                            prev.includes(b.id) ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-all ${
                          active
                            ? 'bg-fashion text-white border-fashion'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-fashion/50'
                        }`}
                      >
                        {b.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Travel preferences */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <Compass className="w-4 h-4 text-travel" />
              Travel Preferences
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Budget Level
                </label>
                <select
                  value={travelBudget}
                  onChange={(e) => setTravelBudget(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Backpacker / Economy">Backpacker / Economy</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Luxury Resorts">Luxury Resorts</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Trip Length
                </label>
                <select
                  value={travelTripLength}
                  onChange={(e) => setTravelTripLength(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="Weekend (2-3 days)">Weekend (2-3 days)</option>
                  <option value="4-7 days">4-7 days</option>
                  <option value="Extended (8+ days)">Extended (8+ days)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Grocery & Kiryana Settings */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              Grocery Stores &amp; Local Kiryana
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Your City
                </label>
                <select
                  value={groceryCity}
                  onChange={(e) => setGroceryCity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  {['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Kiryana Shop Name
                </label>
                <input
                  type="text"
                  value={kiryanaName}
                  onChange={(e) => setKiryanaName(e.target.value)}
                  placeholder="E.g., Bismillah General Store"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Kiryana WhatsApp Number
                </label>
                <input
                  type="text"
                  value={kiryanaWhatsapp}
                  onChange={(e) => setKiryanaWhatsapp(e.target.value)}
                  placeholder="03001234567 or +923001234567"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>
            </div>

            {availableStores.length > 0 && (
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 dark:text-slate-300 mb-1.5">
                  Preferred Grocery Stores
                </label>
                <div className="flex flex-wrap gap-2">
                  {availableStores.map((st) => {
                    const checked = preferredStores.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setPreferredStores((prev) =>
                            prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                          checked
                            ? 'border-primary bg-primary-soft text-primary-dark dark:bg-primary-soft dark:text-primary'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {checked ? '✓ ' : '+ '}
                        {st.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 pt-1">
              <input
                type="checkbox"
                checked={analyticsOptOut}
                onChange={(e) => setAnalyticsOptOut(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                Opt out of outbound store click analytics (Privacy: we only hash item names and never send personal data to stores).
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="py-2.5 px-6 rounded-xl bg-primary hover:bg-primary-dark text-white font-medium text-sm shadow-md shadow-emerald-600/20 disabled:opacity-50 transition-all flex items-center gap-2"
          >
            {savingPrefs ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save All Preferences</span>
              </>
            )}
          </button>
        </form>

          {/* My Travel Inquiries */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <Compass className="w-4 h-4 text-travel" />
              My Travel Inquiries ({travelLeads.length})
            </div>
            {travelLeads.length === 0 ? (
              <p className="text-xs text-slate-500">
                No travel quote inquiries yet. Use &quot;Request a quote&quot; on any Travel itinerary.
              </p>
            ) : (
              <div className="space-y-2">
                {travelLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {lead.agencyName} — {lead.details?.destination || lead.itineraryId || 'Pakistan Trip'}
                      </div>
                      <div className="text-slate-500">
                        {lead.details?.travelers || 2} travelers • {lead.details?.preferredDates || 'Flexible'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          lead.status === 'closed'
                            ? 'bg-slate-200 text-slate-700'
                            : lead.status === 'contacted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {lead.status}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/travel/leads/${lead.id}`, { method: 'DELETE' });
                            setTravelLeads((prev) => prev.filter((l) => l.id !== lead.id));
                            success('Inquiry deleted.');
                          } catch (err) {
                            error(err.message || 'Could not delete inquiry.');
                          }
                        }}
                        className="text-danger font-semibold hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 2: SECURITY */}
      {activeTab === 'security' && (
        <form onSubmit={handleChangePassword} className="space-y-4 max-w-md">
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                New Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <button
              type="submit"
              disabled={updatingPassword}
              className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-dark text-white font-medium text-xs sm:text-sm shadow-md shadow-emerald-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
            >
              {updatingPassword ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Updating...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Update Password</span>
                </>
              )}
            </button>
          </div>
        </form>

          {/* My Travel Inquiries */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <Compass className="w-4 h-4 text-travel" />
              My Travel Inquiries ({travelLeads.length})
            </div>
            {travelLeads.length === 0 ? (
              <p className="text-xs text-slate-500">
                No travel quote inquiries yet. Use &quot;Request a quote&quot; on any Travel itinerary.
              </p>
            ) : (
              <div className="space-y-2">
                {travelLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {lead.agencyName} — {lead.details?.destination || lead.itineraryId || 'Pakistan Trip'}
                      </div>
                      <div className="text-slate-500">
                        {lead.details?.travelers || 2} travelers • {lead.details?.preferredDates || 'Flexible'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          lead.status === 'closed'
                            ? 'bg-slate-200 text-slate-700'
                            : lead.status === 'contacted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {lead.status}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/travel/leads/${lead.id}`, { method: 'DELETE' });
                            setTravelLeads((prev) => prev.filter((l) => l.id !== lead.id));
                            success('Inquiry deleted.');
                          } catch (err) {
                            error(err.message || 'Could not delete inquiry.');
                          }
                        }}
                        className="text-danger font-semibold hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 3: DANGER ZONE */}
      {activeTab === 'danger' && (
        <form onSubmit={handleDeleteAccount} className="space-y-4 max-w-lg">
          <div className="p-6 rounded-3xl bg-danger/10 dark:bg-danger/10 border border-danger dark:border-danger/50 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-danger dark:text-danger font-bold text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              Permanently Delete Account
            </div>

            <p className="text-xs text-danger dark:text-danger leading-relaxed">
              This action is permanent and irreversible. Your account credentials, taste profile, saved favorites, feedback, and history logs will be removed immediately.
            </p>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm your password
              </label>
              <input
                type="password"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-danger/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 dark:text-slate-300 mb-1.5">
                Type &ldquo;DELETE&rdquo; to confirm
              </label>
              <input
                type="text"
                required
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-danger/20"
              />
            </div>

            <button
              type="submit"
              disabled={deletingAccount || deleteConfirmText !== 'DELETE'}
              className="w-full py-2.5 px-4 rounded-xl bg-danger hover:bg-danger text-white font-semibold text-xs sm:text-sm shadow-md shadow-danger/20 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
            >
              {deletingAccount ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Deleting account...</span>
                </>
              ) : (
                <span>Permanently Delete My Account</span>
              )}
            </button>
          </div>
        </form>

          {/* My Travel Inquiries */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              <Compass className="w-4 h-4 text-travel" />
              My Travel Inquiries ({travelLeads.length})
            </div>
            {travelLeads.length === 0 ? (
              <p className="text-xs text-slate-500">
                No travel quote inquiries yet. Use &quot;Request a quote&quot; on any Travel itinerary.
              </p>
            ) : (
              <div className="space-y-2">
                {travelLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {lead.agencyName} — {lead.details?.destination || lead.itineraryId || 'Pakistan Trip'}
                      </div>
                      <div className="text-slate-500">
                        {lead.details?.travelers || 2} travelers • {lead.details?.preferredDates || 'Flexible'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          lead.status === 'closed'
                            ? 'bg-slate-200 text-slate-700'
                            : lead.status === 'contacted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {lead.status}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/travel/leads/${lead.id}`, { method: 'DELETE' });
                            setTravelLeads((prev) => prev.filter((l) => l.id !== lead.id));
                            success('Inquiry deleted.');
                          } catch (err) {
                            error(err.message || 'Could not delete inquiry.');
                          }
                        }}
                        className="text-danger font-semibold hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
