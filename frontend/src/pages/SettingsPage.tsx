/** Settings page – application info, model config, and color-coded system diagnostics. */

import { useState, useEffect } from 'react';
import {
  Cpu,
  Loader2,
  RefreshCw,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import type { HealthInfo } from '../types';

export default function SettingsPage() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getHealth();
      setHealth(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cannot reach backend');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
  }, []);

  const isGeminiPrimary = health?.model.active_provider === 'gemini';
  const systemHealthy = Boolean(health && health.database === 'connected' && !error);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Classic Header Card */}
      <div className="card p-5 bg-gradient-to-r from-white via-indigo-50/35 to-stone-50 dark:from-slate-900 dark:via-indigo-950/20 dark:to-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 flex items-center justify-center flex-shrink-0">
              <img
                src="/gifs/studio-orb.gif"
                alt="SpeechFlow engine status"
                className="w-10 h-10 object-contain"
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <span aria-hidden="true">⚙️</span>
                <span>Settings</span>
              </h1>
              <p className="text-sm text-stone-600 dark:text-slate-400 mt-0.5">
                Application configuration, active AI engine, and connection diagnostics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {!loading && (
              <span className={`badge-pill ${
                systemHealthy
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
              }`}>
                {systemHealthy ? 'All Systems Healthy' : 'Check Connections'}
              </span>
            )}
            <button
              onClick={loadHealth}
              disabled={loading}
              className="btn-secondary flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Application Info */}
      <div className="card p-5 border-t-4 border-t-primary-500">
        <h2 className="text-base font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
          <span aria-hidden="true">🧩</span>
          <span>Application Information</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <InfoRow label="Application" value="SpeechFlow" />
          <InfoRow label="Version" value="1.0.0" />
          <InfoRow label="Framework (Backend)" value="FastAPI + Python" />
          <InfoRow label="Framework (Frontend)" value="React + TypeScript + Vite" />
          <InfoRow label="Database" value="PostgreSQL" />
          <InfoRow
            label="AI Engine"
            value={
              isGeminiPrimary
                ? `Gemini (${health?.model.gemini_model || 'gemini-3.5-flash'})`
                : 'Faster-Whisper'
            }
          />
        </div>
      </div>

      {/* Connection Status */}
      <div className="card p-5 border-t-4 border-t-emerald-500">
        <h2 className="text-base font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
          <span aria-hidden="true">🔌</span>
          <span>Connection Status</span>
        </h2>
        {loading ? (
          <div className="flex items-center gap-2 text-stone-500 dark:text-slate-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin text-primary-600" />
            Checking connections...
          </div>
        ) : error ? (
          <div className="space-y-3">
            <StatusRow label="Backend API" status={false} detail={error} />
            <StatusRow label="Database" status={false} />
            <StatusRow label="AI Model" status={false} />
          </div>
        ) : health ? (
          <div className="space-y-3">
            <StatusRow label="Backend API" status={true} detail="Online" />
            <StatusRow
              label="Database"
              status={health.database === 'connected'}
              detail={health.database}
            />
            <StatusRow
              label="AI Model (Faster-Whisper)"
              status={health.model.loaded || isGeminiPrimary}
              detail={
                health.model.loaded
                  ? 'Loaded'
                  : isGeminiPrimary
                    ? 'Standby (Gemini active)'
                    : 'Not loaded (will load on first use)'
              }
            />
            <StatusRow
              label="Gemini API (Optional)"
              status={Boolean(health.model.gemini_configured)}
              detail={
                health.model.gemini_configured
                  ? `Active (${health.model.gemini_model || 'gemini-3.5-flash'})`
                  : 'Not configured'
              }
            />
          </div>
        ) : null}
      </div>

      {/* Model Configuration */}
      <div className="card p-5 border-t-4 border-t-violet-500">
        <h2 className="text-base font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-violet-600 dark:text-violet-400" />
          <span>Model Configuration</span>
        </h2>
        {health ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <InfoRow
              label="Active Provider"
              value={health.model.active_provider || 'faster-whisper'}
            />
            <InfoRow label="Model Size" value={health.model.model_size} />
            <InfoRow label="Device" value={health.model.device} />
            <InfoRow label="Compute Type" value={health.model.compute_type} />
            <InfoRow label="Language" value={health.model.language} />
            {health.settings && (
              <>
                <InfoRow
                  label="Chunk Duration"
                  value={`${String(health.settings.chunk_duration_s)}s`}
                />
                <InfoRow
                  label="Overlap Duration"
                  value={`${String(health.settings.overlap_duration_s)}s`}
                />
              </>
            )}
          </div>
        ) : (
          <p className="text-sm text-stone-500 dark:text-slate-400">Not available</p>
        )}
      </div>

      {/* Database Info */}
      <div className="card p-5 border-t-4 border-t-amber-500">
        <h2 className="text-base font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
          <span aria-hidden="true">🗄️</span>
          <span>Database Information</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <InfoRow label="Engine" value="PostgreSQL" />
          <InfoRow label="ORM" value="SQLAlchemy (async)" />
          <InfoRow label="Migrations" value="Alembic" />
          <InfoRow
            label="Status"
            value={health?.database === 'connected' ? 'Connected' : 'Disconnected'}
          />
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 px-3.5 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/70 dark:border-slate-800">
      <span className="text-xs font-medium text-stone-500 dark:text-slate-400">{label}</span>
      <span className="text-sm font-semibold text-stone-900 dark:text-slate-100">{value}</span>
    </div>
  );
}

function StatusRow({
  label,
  status,
  detail,
}: {
  label: string;
  status: boolean;
  detail?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between py-2.5 px-3.5 rounded-xl border ${
        status
          ? 'bg-emerald-50/40 border-emerald-200/70 dark:bg-emerald-950/20 dark:border-emerald-900/50'
          : 'bg-rose-50/50 border-rose-200/70 dark:bg-rose-950/20 dark:border-rose-900/50'
      }`}
    >
      <span className="text-sm font-medium text-stone-800 dark:text-slate-200">{label}</span>
      <div className="flex items-center gap-2.5">
        {detail && (
          <span
            className={`text-xs font-medium ${
              status ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
            }`}
          >
            {detail}
          </span>
        )}
        {status ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
        ) : (
          <XCircle className="w-4 h-4 text-rose-500" />
        )}
      </div>
    </div>
  );
}
