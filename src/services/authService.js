import { apiRequest, clearCsrfCache } from './apiClient';

export const authService = {
  async getMe() {
    return apiRequest('/api/auth/me');
  },

  async login(credentials) {
    clearCsrfCache();
    return apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },

  async register(userData) {
    clearCsrfCache();
    return apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
  },

  async logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      clearCsrfCache();
    }
  },

  async requestPasswordReset(email) {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword({ token, newPassword }) {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  },

  async getProfile() {
    return apiRequest('/api/profile');
  },

  async updatePreferences(category, preferences) {
    return apiRequest('/api/profile/preferences', {
      method: 'PUT',
      body: JSON.stringify({ category, preferences }),
    });
  },

  async updateAllPreferences(preferences) {
    return apiRequest('/api/profile/preferences/all', {
      method: 'PUT',
      body: JSON.stringify(preferences),
    });
  },

  async changePassword({ currentPassword, newPassword }) {
    return apiRequest('/api/profile/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  async deleteAccount({ password }) {
    return apiRequest('/api/profile', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
  },
};
