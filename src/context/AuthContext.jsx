import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/authService';

const DEFAULT_APP_CONFIG = {
  premiumEnabled: false,
  betaFree: true,
  fairUse: { dailyAiLimit: 30, maxPerMinute: 5 },
};

const AuthContext = createContext({
  user: null,
  preferences: { food: {}, fashion: {}, travel: {} },
  loading: true,
  isAuthenticated: false,
  appConfig: DEFAULT_APP_CONFIG,
  premiumEnabled: false,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  reloadUser: async () => {},
  updatePreferences: async () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [preferences, setPreferences] = useState({ food: {}, fashion: {}, travel: {} });
  const [loading, setLoading] = useState(true);
  const [appConfig, setAppConfig] = useState(DEFAULT_APP_CONFIG);

  const fetchCurrentUser = useCallback(async () => {
    try {
      const data = await authService.getMe();
      if (data && data.user) {
        setUser(data.user);
        if (data.preferences) {
          setPreferences(data.preferences);
        } else {
          try {
            const profile = await authService.getProfile();
            if (profile && profile.preferences) {
              setPreferences(profile.preferences);
            }
          } catch {
            // ignore
          }
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCurrentUser();
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (cfg && typeof cfg.premiumEnabled === 'boolean') {
          setAppConfig(cfg);
        }
      })
      .catch(() => {});
  }, [fetchCurrentUser]);

  const login = async (credentials) => {
    const res = await authService.login(credentials);
    if (res && res.user) {
      setUser(res.user);
      if (res.preferences) setPreferences(res.preferences);
    }
    await fetchCurrentUser();
    return res;
  };

  const register = async (userData) => {
    const res = await authService.register(userData);
    if (res && res.user) {
      setUser(res.user);
      if (res.preferences) setPreferences(res.preferences);
    }
    await fetchCurrentUser();
    return res;
  };

  const logout = async () => {
    await authService.logout();
    setUser(null);
    setPreferences({ food: {}, fashion: {}, travel: {} });
  };

  const reloadUser = async () => {
    await fetchCurrentUser();
  };

  const updatePreferences = async (category, newPrefs) => {
    const res = await authService.updatePreferences(category, newPrefs);
    setPreferences((prev) => ({
      ...prev,
      [category]: res.preferences?.[category] || newPrefs,
    }));
    return res;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        preferences,
        loading,
        isAuthenticated: !!user,
        appConfig,
        premiumEnabled: Boolean(appConfig?.premiumEnabled),
        login,
        register,
        logout,
        reloadUser,
        updatePreferences,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
