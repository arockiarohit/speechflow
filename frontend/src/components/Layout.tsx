/** Main layout with classic studio sidebar navigation and contextual top header. */

import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Mic,
  History,
  Settings,
  Menu,
  X,
  Sun,
  Moon,
  AudioWaveform,
} from 'lucide-react';
import { useState } from 'react';
import { useDarkMode } from '../hooks/useDarkMode';

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/transcribe', icon: Mic, label: 'Live Transcription' },
  { to: '/history', icon: History, label: 'Transcription History' },
  { to: '/settings', icon: Settings, label: 'Settings' },
];

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Workspace Overview',
  '/transcribe': 'Live Transcription Studio',
  '/history': 'Saved Transcripts & CRUD',
  '/settings': 'Engine & System Diagnostics',
};

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDark, toggleDark] = useDarkMode();
  const location = useLocation();
  const pageTitle = PAGE_TITLES[location.pathname] || 'SpeechFlow';

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 
          border-r border-stone-200 dark:border-slate-800 transform transition-transform duration-200
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
          flex flex-col`}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-5 h-16 border-b border-stone-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary-600 to-indigo-500 flex items-center justify-center shadow-sm">
              <AudioWaveform className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-base font-bold font-display text-stone-900 dark:text-white tracking-tight block leading-none">
                SpeechFlow
              </span>
              <span className="text-[11px] text-stone-400 dark:text-slate-500 font-medium">
                Voice Studio
              </span>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-slate-800"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 border ${
                  isActive
                    ? 'bg-primary-50/90 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 border-primary-200/80 dark:border-primary-800/60 shadow-sm'
                    : 'border-transparent text-stone-600 dark:text-slate-400 hover:bg-stone-100/80 dark:hover:bg-slate-800/70 hover:text-stone-900 dark:hover:text-slate-100'
                }`
              }
            >
              <item.icon className="w-4 h-4 flex-shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="px-4 py-3.5 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
          <span className="font-medium">✨ Classic Edition</span>
          <span className="text-[11px] px-2 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 font-mono">
            v1.0
          </span>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-16 flex items-center justify-between px-4 lg:px-8 border-b border-stone-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/90 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-sm">
              <span className="text-stone-400 dark:text-slate-500 font-medium">SpeechFlow</span>
              <span className="text-stone-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-stone-800 dark:text-slate-100">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200/80 dark:border-slate-700">
              <span aria-hidden="true">🎧</span>
              Multilingual Audio
            </span>

            <button
              onClick={toggleDark}
              className="p-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:bg-stone-50 dark:hover:bg-slate-700 transition-colors shadow-sm"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-primary-600" />}
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
