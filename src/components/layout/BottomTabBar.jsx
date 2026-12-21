import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, UtensilsCrossed, CalendarDays, MessageCircle, Menu } from 'lucide-react';

export default function BottomTabBar({ onOpenMore }) {
  const tabClass = ({ isActive }) =>
    `flex-1 min-h-[44px] py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
      isActive ? 'text-primary font-semibold' : 'text-mute hover:text-ink'
    }`;

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-line pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-stretch justify-around px-1">
        <NavLink to="/dashboard" className={tabClass}>
          <LayoutDashboard className="w-5 h-5" />
          <span>Home</span>
        </NavLink>
        <NavLink to="/recipes" className={tabClass}>
          <UtensilsCrossed className="w-5 h-5" />
          <span>Recipes</span>
        </NavLink>
        <NavLink to="/planner" className={tabClass}>
          <CalendarDays className="w-5 h-5" />
          <span>Planner</span>
        </NavLink>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('pasand:open-chat'))}
          className="flex-1 min-h-[44px] py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-mute hover:text-ink transition-colors"
        >
          <MessageCircle className="w-5 h-5" />
          <span>Chat</span>
        </button>
        <button
          type="button"
          onClick={onOpenMore}
          className="flex-1 min-h-[44px] py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-mute hover:text-ink transition-colors"
        >
          <Menu className="w-5 h-5" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}
