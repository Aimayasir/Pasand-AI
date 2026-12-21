import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { initNativeShell } from './services/nativeService';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ProtectedRoute, PublicOnlyRoute } from './components/auth/ProtectedRoute';

import AppLayout from './components/layout/AppLayout';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import OnboardingPage from './pages/OnboardingPage';
import DashboardPage from './pages/DashboardPage';
import RecipesPage from './pages/RecipesPage';
import FashionPage from './pages/FashionPage';
import TravelPage from './pages/TravelPage';
import FavoritesPage from './pages/FavoritesPage';
import HistoryPage from './pages/HistoryPage';
import ShoppingListPage from './pages/ShoppingListPage';
import ProfilePage from './pages/ProfilePage';
import PlannerPage from './pages/PlannerPage';
import PricingPage from './pages/PricingPage';
import BillingPage from './pages/BillingPage';
import B2BPortalPage from './pages/B2BPortalPage';
import AdminPage from './pages/AdminPage';
import CookModePage from './pages/CookModePage';
import ReferralsPage from './pages/ReferralsPage';
import PwaManager from './components/PwaManager';

function PremiumGateRoute({ children }) {
  const { premiumEnabled } = useAuth();
  if (!premiumEnabled) return <Navigate to="/family" replace />;
  return children;
}

export default function App() {
  useEffect(() => {
    let cleanup = () => {};
    initNativeShell().then((fn) => {
      if (typeof fn === 'function') cleanup = fn;
    });
    return () => cleanup();
  }, []);

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <PwaManager />
            <Routes>
              {/* Public-only routes */}
              <Route
                path="/"
                element={
                  <PublicOnlyRoute>
                    <LandingPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <LoginPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnlyRoute>
                    <RegisterPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <PublicOnlyRoute>
                    <ForgotPasswordPage />
                  </PublicOnlyRoute>
                }
              />

              {/* Onboarding Wizard (Protected) */}
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <OnboardingPage />
                  </ProtectedRoute>
                }
              />

              {/* Full-screen Cooking Mode (Protected) */}
              <Route
                path="/cook/:recipeId"
                element={
                  <ProtectedRoute>
                    <CookModePage />
                  </ProtectedRoute>
                }
              />

              {/* Authenticated Dashboard & Feature routes wrapped in AppLayout */}
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/recipes" element={<RecipesPage />} />
                <Route path="/fashion" element={<FashionPage />} />
                <Route path="/travel" element={<TravelPage />} />
                <Route path="/favorites" element={<FavoritesPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/shopping-list" element={<ShoppingListPage />} />
                <Route path="/planner" element={<PlannerPage />} />
                <Route path="/family" element={<BillingPage />} />
                <Route
                  path="/pricing"
                  element={
                    <PremiumGateRoute>
                      <PricingPage />
                    </PremiumGateRoute>
                  }
                />
                <Route
                  path="/billing"
                  element={
                    <PremiumGateRoute>
                      <BillingPage />
                    </PremiumGateRoute>
                  }
                />
                <Route path="/referrals" element={<ReferralsPage />} />
                <Route path="/b2b" element={<B2BPortalPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/profile" element={<ProfilePage />} />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
