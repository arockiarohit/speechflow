/** Transcription History page with debounced search, filters, color language badges, and accessible CRUD modals. */

import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Trash2,
  Loader2,
  X,
  Save,
  Clock,
  ArrowUpDown,
} from 'lucide-react';
import { api } from '../services/api';
import ConfirmDialog from '../components/ConfirmDialog';
import { formatDate, formatDuration } from '../utils/format';
import { formatLanguageLabel, getLanguageBadgeClass } from '../utils/language';
import type { Transcription, TranscriptionListResponse } from '../types';

export default function HistoryPage() {
  const [data, setData] = useState<TranscriptionListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters with debounced search to avoid per-keystroke API storms
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [language, setLanguage] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // View modal
  const [viewItem, setViewItem] = useState<Transcription | null>(null);

  // Edit modal
  const [editItem, setEditItem] = useState<Transcription | null>(null);
  const [editText, setEditText] = useState('');
  const [editLanguage, setEditLanguage] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete modal
  const [deleteItem, setDeleteItem] = useState<Transcription | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadData = useCallback(
    async (overrideSearch?: string) => {
      const effectiveSearch = overrideSearch !== undefined ? overrideSearch : debouncedSearch;
      try {
        setLoading(true);
        setError(null);
        const result = await api.getTranscriptions({
          page,
          page_size: pageSize,
          search: effectiveSearch || undefined,
          language: language || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          sort_order: sortOrder,
        });
        setData(result);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load transcription history');
      } finally {
        setLoading(false);
      }
    },
    [page, debouncedSearch, language, dateFrom, dateTo, sortOrder]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Escape-to-close support for View and Edit modals
  useEffect(() => {
    if (!viewItem && !editItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editItem && !editSaving) setEditItem(null);
        else if (viewItem) setViewItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewItem, editItem, editSaving]);

  const handleSearch = () => {
    setPage(1);
    setDebouncedSearch(search);
    loadData(search);
  };

  const handleClearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setLanguage('');
    setDateFrom('');
    setDateTo('');
    setSortOrder('newest');
    setPage(1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSearch();
  };

  const handleEdit = (item: Transcription) => {
    setEditError(null);
    setEditItem(item);
    setEditText(item.transcription_text);
    setEditLanguage(item.language || '');
  };

  const handleEditSave = async () => {
    if (!editItem) return;
    try {
      setEditSaving(true);
      setEditError(null);
      await api.updateTranscription(editItem.id, {
        transcription_text: editText.trim(),
        language: editLanguage.trim() || null,
      });
      setEditItem(null);
      loadData();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;
    try {
      setDeleting(true);
      setDeleteError(null);
      await api.deleteTranscription(deleteItem.id);
      const isLastItemOnExtraPage = (data?.items.length || 0) <= 1 && page > 1;
      setDeleteItem(null);
      if (isLastItemOnExtraPage) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        loadData();
      }
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const hasActiveFilters = Boolean(search || language || dateFrom || dateTo);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header Card with Archive Animation */}
      <div className="card p-5 bg-gradient-to-r from-white via-emerald-50/35 to-stone-50 dark:from-slate-900 dark:via-emerald-950/20 dark:to-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center flex-shrink-0">
              <img
                src="/gifs/archive-pulse.gif"
                alt="SpeechFlow database archive"
                className="w-9 h-9 object-contain"
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <span aria-hidden="true">🗂️</span>
                <span>Transcription History</span>
              </h1>
              <p className="text-sm text-stone-600 dark:text-slate-400 mt-0.5">
                Search, view, edit, and manage your saved PostgreSQL records
              </p>
            </div>
          </div>

          {data && (
            <span className="badge-pill bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80">
              {data.total} saved {data.total === 1 ? 'record' : 'records'}
            </span>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4">
        <div className="flex flex-wrap gap-3 items-center">
          <div className="flex-1 min-w-[200px]">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
              <input
                type="text"
                placeholder="Search transcriptions..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                onKeyDown={handleKeyDown}
                className="input-field pl-10"
                aria-label="Search transcriptions"
              />
            </div>
          </div>

          <select
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
            className="input-field w-auto"
            aria-label="Filter by language"
          >
            <option value="">All Languages</option>
            <option value="en">English (en)</option>
            <option value="hi">Hindi (hi)</option>
            <option value="ta">Tamil (ta)</option>
            <option value="mixed">Mixed (Hindi-English)</option>
            <option value="ta-en">Mixed (Tamil-English)</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="input-field w-auto"
            aria-label="From date"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="input-field w-auto"
            aria-label="To date"
          />

          <button
            onClick={() => setSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')}
            className="btn-secondary flex items-center gap-1.5"
            aria-label="Toggle sort order"
          >
            <ArrowUpDown className="w-4 h-4" />
            {sortOrder === 'newest' ? 'Newest' : 'Oldest'}
          </button>

          <button onClick={handleSearch} className="btn-primary" aria-label="Apply filters">
            <Filter className="w-4 h-4" />
          </button>

          {hasActiveFilters && (
            <button onClick={handleClearFilters} className="btn-secondary text-xs">
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-14 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
          <p className="text-sm text-stone-500 dark:text-slate-400">Loading saved history...</p>
        </div>
      ) : error ? (
        <div className="card p-8 text-center border-rose-200 dark:border-rose-900/60">
          <p className="text-rose-600 dark:text-rose-400 font-medium">{error}</p>
          <button onClick={() => loadData()} className="btn-primary mt-4">
            Retry
          </button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="card p-12 text-center space-y-2">
          <div className="text-4xl mb-2" aria-hidden="true">📭</div>
          <p className="text-base font-semibold text-stone-700 dark:text-slate-200">No transcriptions found</p>
          <p className="text-sm text-stone-500 dark:text-slate-400">
            {hasActiveFilters
              ? 'Try clearing or adjusting your search filters'
              : 'Start recording to create your first transcription'}
          </p>
        </div>
      ) : (
        <>
          <div className="text-xs font-medium text-stone-500 dark:text-slate-400">
            Showing {data.items.length} of {data.total} results
          </div>

          <div className="space-y-3">
            {data.items.map((item) => (
              <div
                key={item.id}
                className="card p-4 border-l-4 border-l-primary-500/80 hover:border-primary-300 dark:hover:border-primary-700 hover:shadow-md transition-all duration-150"
              >
                <div className="flex items-start gap-4">
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-sm font-medium text-stone-900 dark:text-slate-100 line-clamp-2 cursor-pointer hover:text-primary-700 dark:hover:text-primary-300 transition-colors"
                      onClick={() => setViewItem(item)}
                    >
                      {item.transcription_text}
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
                      {item.language && (
                        <span className={`badge-pill text-[11px] ${getLanguageBadgeClass(item.language)}`}>
                          {formatLanguageLabel(item.language)}
                        </span>
                      )}
                      {item.duration_seconds != null && (
                        <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-slate-400 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {formatDuration(item.duration_seconds)}
                        </span>
                      )}
                      <span className="text-xs text-stone-400 dark:text-slate-500">
                        {formatDate(item.created_at, true)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => setViewItem(item)}
                      className="p-2 rounded-lg hover:bg-primary-50 dark:hover:bg-primary-950/60 text-stone-500 hover:text-primary-600 transition-colors"
                      title="View"
                      aria-label={`View transcription ${item.id}`}
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleEdit(item)}
                      className="p-2 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/50 text-stone-500 hover:text-amber-600 transition-colors"
                      title="Edit"
                      aria-label={`Edit transcription ${item.id}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteItem(item);
                      }}
                      className="p-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-stone-500 hover:text-rose-600 transition-colors"
                      title="Delete"
                      aria-label={`Delete transcription ${item.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          {data.total_pages > 1 && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="btn-secondary"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-medium text-stone-600 dark:text-slate-300 px-3 tabular-nums">
                Page {data.page} of {data.total_pages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
                disabled={page >= data.total_pages}
                className="btn-secondary"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}

      {/* View modal */}
      {viewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-modal-title"
        >
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]" onClick={() => setViewItem(null)} />
          <div className="relative bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full p-6 z-10">
            <div className="flex items-center justify-between mb-4">
              <h3 id="view-modal-title" className="text-lg font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                <span aria-hidden="true">📄</span>
                <span>Transcription #{viewItem.id}</span>
              </h3>
              <button
                onClick={() => setViewItem(null)}
                className="p-1.5 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg text-stone-500"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500 dark:text-slate-400 mb-4">
              {viewItem.language && (
                <span className={`badge-pill ${getLanguageBadgeClass(viewItem.language)}`}>
                  {formatLanguageLabel(viewItem.language)}
                </span>
              )}
              <span>Duration: {formatDuration(viewItem.duration_seconds)}</span>
              <span>Created: {formatDate(viewItem.created_at, true)}</span>
            </div>
            <div className="p-4 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/70 dark:border-slate-800 max-h-80 overflow-y-auto text-sm text-stone-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
              {viewItem.transcription_text}
            </div>
            <div className="flex justify-end gap-2.5 mt-5 pt-4 border-t border-stone-100 dark:border-slate-800">
              <button
                onClick={() => {
                  const target = viewItem;
                  setViewItem(null);
                  handleEdit(target);
                }}
                className="btn-secondary text-xs"
              >
                Edit
              </button>
              <button onClick={() => setViewItem(null)} className="btn-primary text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit modal */}
      {editItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => !editSaving && setEditItem(null)}
          />
          <div className="relative bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-6 z-10">
            <div className="flex items-center justify-between mb-4">
              <h3 id="edit-modal-title" className="text-lg font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                <span aria-hidden="true">✏️</span>
                <span>Edit Transcription</span>
              </h3>
              <button
                onClick={() => setEditItem(null)}
                disabled={editSaving}
                className="p-1.5 hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg text-stone-500"
                aria-label="Close edit modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="mb-3 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
              >
                {editError}
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label htmlFor="edit-language-input" className="block text-xs font-semibold text-stone-500 dark:text-slate-400 mb-1.5">
                  Language
                </label>
                <input
                  id="edit-language-input"
                  type="text"
                  value={editLanguage}
                  onChange={(e) => setEditLanguage(e.target.value)}
                  className="input-field"
                  placeholder="e.g., en, hi, mixed"
                />
              </div>
              <div>
                <label htmlFor="edit-text-input" className="block text-xs font-semibold text-stone-500 dark:text-slate-400 mb-1.5">
                  Transcript Text
                </label>
                <textarea
                  id="edit-text-input"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="input-field min-h-[150px] resize-y"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-5 pt-4 border-t border-stone-100 dark:border-slate-800">
              <button onClick={() => setEditItem(null)} disabled={editSaving} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={handleEditSave}
                disabled={editSaving || !editText.trim()}
                className="btn-primary flex items-center gap-1.5"
              >
                {editSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        isOpen={!!deleteItem}
        title="Delete Transcription"
        message="Are you sure you want to delete this transcription? This action cannot be undone."
        error={deleteError}
        onConfirm={handleDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeleteItem(null);
        }}
        isLoading={deleting}
      />
    </div>
  );
}
