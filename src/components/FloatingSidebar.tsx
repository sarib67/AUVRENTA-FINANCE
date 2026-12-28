import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { motion } from 'motion/react';
import {
  Search,
  KanbanSquare,
  Globe,
  Mail,
  Sparkles,
  Calculator,
  HelpCircle,
  Landmark,
  Settings,
  Sun,
  Moon,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { CrossfadeBlurIcon } from './MotionPrimitives';
import { DRAWER_ENTER_TRANSITION, DRAWER_EXIT_TRANSITION } from '../utils/motionCurves';
import { prefetchRoute } from '../utils/routePrefetch';

interface FloatingSidebarProps {
  onOpenSearch: () => void;
}

const SIDEBAR_LINKS = [
  { label: 'Treasury', path: '/treasury', icon: Landmark },
  { label: 'Workspace', path: '/workspace', icon: KanbanSquare },
  { label: 'Network Map', path: '/network', icon: Globe },
  { label: 'Mail & Cloud', path: '/mail', icon: Mail },
  { label: 'AI Assistant', path: '/assistant', icon: Sparkles },
  { label: 'Financial Tools', path: '/tools', icon: Calculator },
  { label: 'Help Centre', path: '/help', icon: HelpCircle },
  { label: 'Settings', path: '/settings', icon: Settings },
];

export function FloatingSidebar({ onOpenSearch }: FloatingSidebarProps) {
  const [expanded, setExpanded] = useState(false);
  const { resolvedTheme, toggleTheme } = useTheme();
  const location = useLocation();

  return (
    <>
      {/* Desktop Floating Dark Capsule Dock matching reference video */}
      <aside
        aria-label="Workspace utility dock"
        data-tour="sidebar-dock"
        className="hidden lg:flex fixed left-4 top-1/2 -translate-y-1/2 z-30 flex-col"
      >
        <motion.div
          animate={{ width: expanded ? 188 : 54 }}
          transition={expanded ? DRAWER_ENTER_TRANSITION : DRAWER_EXIT_TRANSITION}
          className="rounded-[18px] bg-[#171717] dark:bg-[#191919] border border-[#262626] dark:border-[#303030] text-white p-2 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.45)] flex flex-col gap-1 overflow-visible"
        >
          {/* Expand/Collapse trigger */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className="group relative flex items-center gap-3 h-9 px-2.5 rounded-xl text-[#A3A3A3] hover:text-white hover:bg-white/10 transition-colors"
          >
            <CrossfadeBlurIcon
              stateKey={expanded ? 'collapse' : 'expand'}
              icon={
                expanded ? (
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0" />
                )
              }
            />
            {expanded && (
              <span className="text-xs font-medium whitespace-nowrap">Collapse</span>
            )}
          </button>

          {/* Search trigger */}
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Global search"
            title="Search (Ctrl+K)"
            className="group relative flex items-center gap-3 h-9 px-2.5 rounded-xl text-[#A3A3A3] hover:text-white hover:bg-white/10 transition-colors"
          >
            <Search className="w-4 h-4 shrink-0" />
            {expanded ? (
              <span className="text-xs font-medium whitespace-nowrap">Search</span>
            ) : (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-50 absolute left-14 px-2.5 py-1 rounded-lg bg-[#171717] text-white border border-[#303030] text-xs font-medium whitespace-nowrap shadow-md">
                Search
              </span>
            )}
          </button>

          <div className="my-1 border-t border-white/10" />

          {/* Utility routes */}
          {SIDEBAR_LINKS.map((item) => {
            const Icon = item.icon;
            const active =
              location.pathname === item.path ||
              location.pathname.startsWith(`${item.path}/`);
            return (
              <NavLink
                key={item.path}
                to={item.path}
                aria-label={item.label}
                onMouseEnter={() => prefetchRoute(item.path)}
                onFocus={() => prefetchRoute(item.path)}
                className={`group relative flex items-center gap-3 h-9 px-2.5 rounded-xl transition-colors ${
                  active
                    ? 'bg-white text-[#171717] font-semibold shadow-sm'
                    : 'text-[#A3A3A3] hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {expanded ? (
                  <span className="text-xs whitespace-nowrap">{item.label}</span>
                ) : (
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-50 absolute left-14 px-2.5 py-1 rounded-lg bg-[#171717] text-white border border-[#303030] text-xs font-medium whitespace-nowrap shadow-md">
                    {item.label}
                  </span>
                )}
              </NavLink>
            );
          })}

          <div className="my-1 border-t border-white/10" />

          {/* Theme toggle at bottom of dark dock matching video */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="group relative flex items-center gap-3 h-9 px-2.5 rounded-xl text-[#A3A3A3] hover:text-white hover:bg-white/10 transition-colors"
          >
            <CrossfadeBlurIcon
              stateKey={resolvedTheme}
              icon={
                resolvedTheme === 'dark' ? (
                  <Sun className="w-4 h-4 shrink-0" />
                ) : (
                  <Moon className="w-4 h-4 shrink-0" />
                )
              }
            />
            {expanded ? (
              <span className="text-xs font-medium whitespace-nowrap">
                {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
              </span>
            ) : (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-14 px-2.5 py-1 rounded-lg bg-[#171717] text-white border border-[#303030] text-xs font-medium whitespace-nowrap shadow-md">
                {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
              </span>
            )}
          </button>
        </motion.div>
      </aside>

      {/* Mobile Bottom Utility Bar (<= 15% mobile height, >= 44px Fitts's Law targets) */}
      <nav
        aria-label="Mobile utility bar"
        className="lg:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 rounded-full bg-[#171717] dark:bg-[#191919] border border-[#303030] text-white px-2 py-1 shadow-xl"
      >
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          className="w-11 h-11 flex items-center justify-center rounded-full text-[#A3A3A3] hover:text-white btn-tactile"
        >
          <Search className="w-4 h-4" />
        </button>
        {SIDEBAR_LINKS.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.path;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              aria-label={item.label}
              className={`w-11 h-11 flex items-center justify-center rounded-full transition-colors btn-tactile ${
                active ? 'bg-white text-[#171717]' : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
            </NavLink>
          );
        })}
        <NavLink
          to="/settings"
          aria-label="Settings"
          className={`w-11 h-11 flex items-center justify-center rounded-full transition-colors btn-tactile ${
            location.pathname === '/settings' ? 'bg-white text-[#171717]' : 'text-[#A3A3A3] hover:text-white'
          }`}
        >
          <Settings className="w-4 h-4" />
        </NavLink>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-11 h-11 flex items-center justify-center rounded-full text-[#A3A3A3] hover:text-white btn-tactile"
        >
          <CrossfadeBlurIcon
            stateKey={resolvedTheme}
            icon={resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          />
        </button>
      </nav>
    </>
  );
}
