import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import HomePage from './pages/HomePage';
import SavedPage from './pages/SavedPage';
import { getSavedRecommendations } from './utils/storage';

export default function App() {
  const [savedCount, setSavedCount] = useState(() => getSavedRecommendations().length);

  const refreshSavedCount = () => {
    const list = getSavedRecommendations();
    setSavedCount(list.length);
  };

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col text-ink">
        {/* Navigation Bar */}
        <Navbar savedCount={savedCount} onKeyUpdate={refreshSavedCount} />

        {/* Main Content Area */}
        <main className="flex-1 max-w-5xl w-full mx-auto px-5 sm:px-8 pt-8 sm:pt-12">
          <Routes>
            <Route
              path="/"
              element={<HomePage onSavedUpdated={refreshSavedCount} />}
            />
            <Route
              path="/saved"
              element={<SavedPage onSavedUpdated={refreshSavedCount} />}
            />
            {/* Catch-all redirect to Home */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        {/* Footer */}
        <footer className="mt-16">
          <div className="max-w-5xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-sm text-mute">
            <span className="font-serif font-bold text-ink">RECOMMENDATIONS</span>
            <span>Recipes, fashion, and travel. Saved on this device.</span>
          </div>
        </footer>
      </div>
    </BrowserRouter>
  );
}
