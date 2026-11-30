import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/authService';

const AuthContext = createContext({
  user: null,
  preferences: { food: {}, fashion: {}, travel: {} },
  loading: true,
  isAuthenticated: false,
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

  const fetchCurrentUser = useCallback(async () => {
    try {
      const data = await authService.getMe();
      if (data && data.authenticated && data.user) {
        setUser(data.user);
        // Also load detailed profile preferences
        try {
          const profile = await authService.getProfile();
          if (profile && profile.preferences) {
            setPreferences(profile.preferences);
          }
        } catch {
          // ignore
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
  }, [fetchCurrentUser]);

  const login = async (credentials) => {
    const res = await authService.login(credentials);
    await fetchCurrentUser();
    return res;
  };

  const register = async (userData) => {
    const res = await authService.register(userData);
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
      [category]: res.preferences || newPrefs,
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
