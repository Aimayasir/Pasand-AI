import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

const ACCESS_TOKEN_KEY = 'pasand_mobile_access_token';
const REFRESH_TOKEN_KEY = 'pasand_mobile_refresh_token';

export function isNativeApp() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getApiBaseUrl() {
  const configured = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (isNativeApp()) {
    return configured || 'https://pasand-ai.onrender.com';
  }
  return '';
}

export function resolveApiUrl(endpoint) {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  const base = getApiBaseUrl();
  if (!base) return endpoint;
  return `${base}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
}

export async function getMobileAccessToken() {
  if (!isNativeApp()) return '';
  try {
    const { value } = await Preferences.get({ key: ACCESS_TOKEN_KEY });
    return value || '';
  } catch {
    return '';
  }
}

export async function getMobileRefreshToken() {
  if (!isNativeApp()) return '';
  try {
    const { value } = await Preferences.get({ key: REFRESH_TOKEN_KEY });
    return value || '';
  } catch {
    return '';
  }
}

export async function saveMobileTokens({ accessToken, refreshToken } = {}) {
  if (!isNativeApp()) return;
  if (accessToken) {
    await Preferences.set({ key: ACCESS_TOKEN_KEY, value: String(accessToken) });
  }
  if (refreshToken) {
    await Preferences.set({ key: REFRESH_TOKEN_KEY, value: String(refreshToken) });
  }
}

export async function clearMobileTokens() {
  if (!isNativeApp()) return;
  await Preferences.remove({ key: ACCESS_TOKEN_KEY });
  await Preferences.remove({ key: REFRESH_TOKEN_KEY });
}

export async function openExternalUrl(url) {
  if (!url) return;
  if (isNativeApp() && /^https?:\/\//i.test(url) && !/wa\.me/i.test(url)) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // Fallback to window.open
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function shareContent({ title, text, url }) {
  if (isNativeApp()) {
    try {
      await Share.share({ title, text, url });
      return true;
    } catch {
      return false;
    }
  }
  if (navigator.share) {
    await navigator.share({ title, text, url });
    return true;
  }
  return false;
}

export async function initNativeShell() {
  if (!isNativeApp()) return () => {};
  try {
    await StatusBar.setBackgroundColor({ color: '#0B6E4F' });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // ignore on unsupported devices
  }
  try {
    await SplashScreen.hide();
  } catch {
    // ignore
  }

  let backListener = null;
  try {
    backListener = await App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack && window.history.length > 1) {
        window.history.back();
      } else {
        App.exitApp();
      }
    });
  } catch {
    // ignore
  }

  return () => {
    backListener?.remove?.();
  };
}
