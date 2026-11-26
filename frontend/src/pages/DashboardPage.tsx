/** Dashboard page with color-highlighted activity cards, animated studio preview, and real DB metrics. */

import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  Loader2,
  AlertCircle,
  Mic,
  RefreshCw,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDate, formatDuration } from '../utils/format';
import {
  formatLanguageLabel,
  getLanguageBadgeClass,
  getLanguageBarColor,
} from '../utils/language';
import type { DashboardStats } from '../types';

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadStats();
  }, []);

  const loadStats = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getDashboardStats();
      setStats(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
        <p className="text-sm text-stone-500 dark:text-slate-400">Loading workspace activity...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card max-w-md mx-auto mt-12 p-8 flex flex-col items-center justify-center text-center gap-4 border-rose-200 dark:border-rose-900/60">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center">
          <AlertCircle className="w-6 h-6 text-rose-500" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-white">Unable to load dashboard</h2>
          <p className="text-sm text-stone-600 dark:text-slate-400 mt-1">{error}</p>
        </div>
        <button onClick={loadStats} className="btn-primary">
          Retry
        </button>
      </div>
    );
  }

  if (!stats) return null;

  const totalLangCount = stats.top_languages.reduce((acc, item) => acc + item.count, 0);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Classic Hero Header */}
      <div className="card p-6 bg-gradient-to-r from-white via-indigo-50/40 to-amber-50/30 dark:from-slate-900 dark:via-indigo-950/25 dark:to-slate-900 border-stone-200/90 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 flex items-center justify-center flex-shrink-0">
              <img
                src="/gifs/studio-orb.gif"
                alt="SpeechFlow audio studio wave"
                className="w-12 h-12 object-contain"
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <span>Dashboard</span>
                <span aria-hidden="true">👋</span>
              </h1>
              <p className="text-sm text-stone-600 dark:text-slate-400 mt-0.5">
                Live overview of your multilingual transcription activity & database records
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-center">
            <button
              onClick={loadStats}
              className="btn-secondary flex items-center gap-2"
              aria-label="Refresh dashboard"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
            <Link to="/transcribe" className="btn-primary flex items-center gap-2">
              <Mic className="w-4 h-4" />
              New Recording
            </Link>
          </div>
        </div>
      </div>

      {/* Color-highlighted Activity Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="stat-card border-t-4 border-t-primary-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Total Transcriptions
            </span>
            <span className="w-8 h-8 rounded-lg bg-primary-50 dark:bg-primary-950/60 flex items-center justify-center text-base" aria-hidden="true">
              📝
            </span>
          </div>
          <span className="text-3xl font-bold text-stone-900 dark:text-white tabular-nums mt-1">
            {stats.total_transcriptions}
          </span>
          <span className="text-xs text-primary-600 dark:text-primary-400 font-medium">
            Saved in PostgreSQL
          </span>
        </div>

        <div className="stat-card border-t-4 border-t-emerald-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Today
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-base" aria-hidden="true">
              🔥
            </span>
          </div>
          <span className="text-3xl font-bold text-stone-900 dark:text-white tabular-nums mt-1">
            {stats.today_transcriptions}
          </span>
          <span className={`text-xs font-medium ${
            stats.today_transcriptions > 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-stone-400 dark:text-slate-500'
          }`}>
            {stats.today_transcriptions > 0 ? 'Active sessions today' : 'No sessions yet today'}
          </span>
        </div>

        <div className="stat-card border-t-4 border-t-amber-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Total Duration
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-base" aria-hidden="true">
              ⏱️
            </span>
          </div>
          <span className="text-3xl font-bold text-stone-900 dark:text-white tabular-nums mt-1">
            {formatDuration(stats.total_duration_seconds)}
          </span>
          <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
            Audio captured & processed
          </span>
        </div>

        <div className="stat-card border-t-4 border-t-violet-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Top Language
            </span>
            <span className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 flex items-center justify-center text-base" aria-hidden="true">
              🌍
            </span>
          </div>
          <span className="text-xl font-bold text-stone-900 dark:text-white truncate mt-1">
            {stats.top_languages.length > 0
              ? formatLanguageLabel(stats.top_languages[0].language)
              : 'N/A'}
          </span>
          <span className="text-xs text-violet-600 dark:text-violet-400 font-medium">
            Most detected speech mode
          </span>
        </div>
      </div>

      {/* Main Analytics & Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Language distribution */}
        <div className="card p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <span aria-hidden="true">🗣️</span>
              <span>Language Distribution</span>
            </h2>
            {stats.top_languages.length > 0 && (
              <span className="badge-pill bg-stone-100 text-stone-600 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                {stats.top_languages.length} active
              </span>
            )}
          </div>

          {stats.top_languages.length === 0 ? (
            <div className="py-10 text-center text-sm text-stone-500 dark:text-slate-400">
              No language statistics recorded yet.
            </div>
          ) : (
            <div className="space-y-4">
              {stats.top_languages.map((lang) => {
                const maxCount = Math.max(...stats.top_languages.map((l) => l.count));
                const barWidth = maxCount > 0 ? (lang.count / maxCount) * 100 : 0;
                const sharePct = totalLangCount > 0 ? Math.round((lang.count / totalLangCount) * 100) : 0;
                return (
                  <div key={lang.language} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className={`badge-pill ${getLanguageBadgeClass(lang.language)}`}>
                        {formatLanguageLabel(lang.language)}
                      </span>
                      <span className="text-xs font-medium text-stone-500 dark:text-slate-400 tabular-nums">
                        {lang.count} ({sharePct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${getLanguageBarColor(lang.language)}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent transcriptions */}
        <div className="card p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2.5">
              <img
                src="/gifs/archive-pulse.gif"
                alt="Recent archive activity"
                className="w-7 h-7 object-contain flex-shrink-0"
              />
              <h2 className="text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Recent Transcriptions</span>
              </h2>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 dark:text-primary-400 hover:text-primary-700"
            >
              Manage all
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {stats.recent_transcriptions.length === 0 ? (
            <div className="py-10 text-center text-sm text-stone-500 dark:text-slate-400">
              No transcriptions saved yet. Record your first clip to see live history here.
            </div>
          ) : (
            <div className="space-y-3">
              {stats.recent_transcriptions.map((t) => (
                <Link
                  key={t.id}
                  to="/history"
                  className="group block p-3.5 rounded-xl bg-stone-50/80 dark:bg-slate-800/40 border border-stone-200/70 dark:border-slate-800 hover:border-primary-300 dark:hover:border-primary-700 hover:bg-white dark:hover:bg-slate-800 transition-all"
                >
                  <p className="text-sm font-medium text-stone-900 dark:text-slate-100 truncate group-hover:text-primary-700 dark:group-hover:text-primary-300 transition-colors">
                    {t.transcription_text}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 mt-2">
                    {t.language && (
                      <span className={`badge-pill text-[11px] ${getLanguageBadgeClass(t.language)}`}>
                        {formatLanguageLabel(t.language)}
                      </span>
                    )}
                    {t.duration_seconds != null && (
                      <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatDuration(t.duration_seconds)}
                      </span>
                    )}
                    <span className="text-xs text-stone-400 dark:text-slate-500 ml-auto">
                      {formatDate(t.created_at)}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
