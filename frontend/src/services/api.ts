/** API service for backend communication. */

const getBaseUrl = (): string => {
  const raw = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `https://${raw}`;
};

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(error.detail || `HTTP ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

// --- Transcription API ---

import type {
  Transcription,
  TranscriptionCreate,
  TranscriptionUpdate,
  TranscriptionListResponse,
  DashboardStats,
  HealthInfo,
} from '../types';

export const api = {
  // Dashboard
  getDashboardStats: () =>
    request<DashboardStats>('/api/dashboard/stats'),

  // Health
  getHealth: () =>
    request<HealthInfo>('/health'),

  // Transcriptions CRUD
  createTranscription: (data: TranscriptionCreate) =>
    request<Transcription>('/api/transcriptions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getTranscriptions: (params?: {
    page?: number;
    page_size?: number;
    search?: string;
    language?: string;
    date_from?: string;
    date_to?: string;
    sort_order?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.append(key, String(value));
        }
      });
    }
    const qs = searchParams.toString();
    return request<TranscriptionListResponse>(`/api/transcriptions${qs ? `?${qs}` : ''}`);
  },

  getTranscription: (id: number) =>
    request<Transcription>(`/api/transcriptions/${id}`),

  updateTranscription: (id: number, data: TranscriptionUpdate) =>
    request<Transcription>(`/api/transcriptions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteTranscription: (id: number) =>
    request<void>(`/api/transcriptions/${id}`, {
      method: 'DELETE',
    }),
};
