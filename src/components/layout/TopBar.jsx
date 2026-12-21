import React from 'react';
import { Menu, Sun, Moon, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

export default function TopBar({ onOpenMobileMenu }) {
  const { user } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };

  return (
    <header className="sticky top-0 z-30 min-h-16 pt-[env(safe-area-inset-top)] bg-card/90 backdrop-blur-md border-b border-line px-4 sm:px-8 flex items-center justify-between">
      <div className="flex items-center gap-3">
        {/* Mobile menu toggle */}
        <button
          onClick={onOpenMobileMenu}
          className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 text-ink hover:bg-primary-soft rounded-lg"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div>
          <h1 className="text-sm sm:text-base font-semibold text-ink flex items-center gap-2">
            <span>{getGreeting()}, {user?.name?.split(' ')[0] || 'Friend'}</span>
            <span className="hidden sm:inline-block text-primary">
              <Sparkles className="w-4 h-4 inline" />
            </span>
          </h1>
          <p className="text-xs text-mute hidden sm:block">
            Your personalized AI companion for Pakistani lifestyle
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Dark / Light Mode Toggle */}
        <button
          onClick={toggleTheme}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl text-ink bg-primary-soft/60 hover:bg-primary-soft transition-colors"
          aria-label="Toggle theme"
        >
          {isDark ? <Sun className="w-5 h-5 text-accent" /> : <Moon className="w-5 h-5 text-primary" />}
        </button>

        {/* User avatar pill */}
        <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-line">
          <div className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center font-bold text-xs shadow-xs">
            {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
          </div>
          <span className="text-xs font-medium text-ink max-w-[120px] truncate">
            {user?.name}
          </span>
        </div>
      </div>
    </header>
  );
}
