import { TIME_ZONE } from './zone';
export interface RequestOptions extends RequestInit {}
export interface ApiError extends Error {
  status?: number;
  requestId?: string | null;
  code?: string;
}

const getEnvApiUrl = () => {
  try {
    if (typeof process !== 'undefined' && process.env) {
      return process.env.NEXT_PUBLIC_API_URL || process.env.VITE_API_URL || '';
    }
  } catch {}
  return '';
};

export const apiBase = (getEnvApiUrl() || '/api').replace(/\/$/, '');
export const assetUrl = (path: string) => `${apiBase}${path.startsWith('/') ? path : `/${path}`}`;

/** The session check the page itself started (app/layout.tsx). Used once; later checks ask again. */
function takeEarlySession(path: string, signal?: AbortSignal | null): Promise<Response> | null {
  const page = globalThis as { fxSession?: Promise<Response> };
  if (path !== '/auth/me' || !page.fxSession) return null;
  const early = page.fxSession;
  delete page.fxSession;
  return Promise.race([
    early,
    new Promise<never>((_, reject) =>
      signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError'))),
    ),
  ]);
}

export async function request(path: string, options: RequestOptions = {}): Promise<any> {
  const headers = new Headers(options.headers || {});
  const hasJsonBody = Boolean(options.body) && !(options.body instanceof FormData);
  if (hasJsonBody && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!headers.has('Accept')) headers.set('Accept', 'application/json, text/csv, application/pdf');

  const controller = options.signal ? null : new AbortController();
  // A file on a slow connection needs longer than an ordinary request.
  const limit = options.body instanceof FormData ? 90_000 : 15_000;
  const timeout = controller ? globalThis.setTimeout(() => controller.abort(), limit) : null;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const authEndpoint = /^\/auth\/(me|google|demo|logout)(?:\/|$)/.test(normalizedPath);

  try {
    const response = await (takeEarlySession(normalizedPath, controller?.signal) ??
      fetch(`${apiBase}${normalizedPath}`, {
        ...options,
        headers,
        credentials: 'include',
        cache: options.cache || 'no-store',
        signal: options.signal || controller?.signal,
      }));

    const type = response.headers.get('content-type') || '';
    if (!response.ok) {
      const data = type.includes('application/json') ? await response.json().catch(() => ({})) : {};
      if (response.status === 401 && !authEndpoint)
        globalThis.dispatchEvent?.(new CustomEvent('hrms:session-expired'));
      const requestId = data.requestId || response.headers.get('X-Request-ID') || null;
      const message = data.error || `Request failed (${response.status}).`;
      const error = new Error(
        requestId && response.status >= 500 ? `${message} Reference: ${requestId}` : message,
      ) as ApiError;
      error.status = response.status;
      error.requestId = requestId;
      throw error;
    }

    if (type.includes('text/csv') || type.includes('application/pdf')) return response.blob();
    return type.includes('application/json') ? response.json() : response;
  } catch (error) {
    const err = error as Error & { code?: string; name?: string };
    if (err?.name === 'AbortError') {
      const timeoutError = new Error(
        'The request timed out. Please check your connection and try again.',
      ) as ApiError;
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    if (err instanceof TypeError) {
      const networkError = new Error(
        'We could not reach the server. Check your connection and try again.',
      ) as ApiError;
      networkError.code = 'NETWORK';
      throw networkError;
    }
    throw error;
  } finally {
    if (timeout) globalThis.clearTimeout(timeout);
  }
}

export const get = (path: string) => request(path);
export const post = (path: string, body: unknown = {}) =>
  request(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) });
export const patch = (path: string, body: unknown = {}) =>
  request(path, { method: 'PATCH', body: JSON.stringify(body) });
export const put = (path: string, body: unknown = {}) =>
  request(path, { method: 'PUT', body: JSON.stringify(body) });
export const del = (path: string) => request(path, { method: 'DELETE' });

export function formatDate(
  value?: string | number | Date | null,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
) {
  if (!value) return '—';
  // A stored time is in UTC; the day it belongs to is the day in India.
  const text = String(value);
  const day = text.length > 10 ? indiaDay(text) : text;
  const date = new Date(`${day}T12:00:00`);
  return new Intl.DateTimeFormat('en-IN', options).format(date);
}

/** One day or several, in words: "Mon, 25 Jan" or "Sun, 24 Jan to Tue, 26 Jan". */
export function dayRange(from: string, to: string = from) {
  const day = (date: string) =>
    formatDate(date.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' });
  return from.slice(0, 10) === to.slice(0, 10) ? day(from) : `${day(from)} to ${day(to)}`;
}

/** The moment a stored time stands for, or null when there is none. */
export function toInstant(value?: string | number | Date | null): Date | null {
  if (value == null || value === '') return null;
  let normalized: string | number | Date = value;
  if (typeof value === 'string') {
    const input = value.trim();
    // SQL timestamps are interpreted as UTC; ISO timestamps with an explicit
    // zone are already unambiguous and must not receive a second `Z` suffix.
    normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(input) ? input : `${input.replace(' ', 'T')}Z`;
  }
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTime(value?: string | number | Date | null) {
  const date = toInstant(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  }).format(date);
}

/** The calendar day on the company's clock (YYYY-MM-DD) a stored UTC timestamp falls on. */
export function indiaDay(value: string) {
  const input = value.trim();
  const iso = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(input) ? input : `${input.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return input.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date);
}

export function toTimeInputValue(value?: string | number | Date | null): string {
  if (value == null || value === '') return '';
  let normalized: string | number | Date = value;
  if (typeof value === 'string') {
    const input = value.trim();
    normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(input) ? input : `${input.replace(' ', 'T')}Z`;
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: TIME_ZONE,
  }).format(date);
}

export function formatMinutes(minutes?: number | null) {
  if (minutes == null) return '—';
  return `${Math.floor(minutes / 60)}h ${String(Math.round(minutes % 60)).padStart(2, '0')}m`;
}

export const todayLocal = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
