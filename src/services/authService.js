import { apiRequest, clearCsrfCache } from './apiClient';
import { clearMobileTokens, saveMobileTokens } from './nativeService';

export const authService = {
  async getMe() {
    return apiRequest('/api/auth/me');
  },

  async login(credentials) {
    clearCsrfCache();
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    await saveMobileTokens({
      accessToken: res?.accessToken || res?.token,
      refreshToken: res?.refreshToken,
    });
    return res;
  },

  async register(userData) {
    clearCsrfCache();
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
    await saveMobileTokens({
      accessToken: res?.accessToken || res?.token,
      refreshToken: res?.refreshToken,
    });
    return res;
  },

  async logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      clearCsrfCache();
      await clearMobileTokens();
    }
  },

  async requestPasswordReset(email) {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword({ token, password, confirmPassword }) {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password, confirmPassword }),
    });
  },

  async getProfile() {
    return apiRequest('/api/profile');
  },

  async updatePreferences(category, preferences) {
    return apiRequest('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ preferences: { [category]: preferences } }),
    });
  },

  async updateAllPreferences(preferences, { onboardingCompleted = true } = {}) {
    return apiRequest('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ onboardingCompleted, preferences }),
    });
  },

  async changePassword({ currentPassword, newPassword, confirmNewPassword }) {
    return apiRequest('/api/profile/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
    });
  },

  async deleteAccount({ password }) {
    return apiRequest('/api/profile', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
  },
};
