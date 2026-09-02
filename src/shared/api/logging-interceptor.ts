// DESTINATION: src/shared/api/logging-interceptor.ts
//
// Console tracing for every request/response an HTTP client makes — full
// URL, request payload, response payload. Gated on `!isProduction()` (the
// app's own environment flag, not Vite's build-time DEV) so a staging build
// served from the same image as production can still opt into it, but a real
// production deployment never prints response bodies to the console.
import { isAxiosError } from 'axios';
import type { AxiosInstance, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { isProduction } from '@/shared/config/env';

interface TimedConfig extends InternalAxiosRequestConfig {
  __loggedAtMs?: number;
}

function baseUrl(config: AxiosRequestConfig): string {
  const path = config.url ?? '';
  const base = /^https?:\/\//.test(path) ? '' : (config.baseURL ?? '');
  return `${base}${path}`;
}

function fullUrl(config: AxiosRequestConfig): string {
  const url = baseUrl(config);
  const params = config.params as Record<string, unknown> | undefined;
  if (!params || Object.keys(params).length === 0) return url;
  const query = new URLSearchParams(params as Record<string, string>).toString();
  return query ? `${url}?${query}` : url;
}

/** Installs request/response console logging on `client`. `label` identifies
 * which client a line came from (this app calls more than one HTTP client —
 * its own backend and the JSONCargo integration — so every line is tagged).
 * Every JSONCargo call in this app is a GET, so "request payload" is its
 * query params, not a body — both are logged separately rather than folded
 * into one field, so neither looks silently empty. */
export function installLoggingInterceptor(client: AxiosInstance, label: string): void {
  if (isProduction()) return;

  client.interceptors.request.use((config) => {
    (config as TimedConfig).__loggedAtMs = performance.now();
    console.groupCollapsed(`%c→ [${label}] ${(config.method ?? 'get').toUpperCase()} ${fullUrl(config)}`, 'color:#4B686C;font-weight:600');
    console.log('URL:', baseUrl(config));
    console.log('Query params:', config.params ?? {});
    console.log('Request body:', config.data ?? null);
    console.groupEnd();
    return config;
  });

  client.interceptors.response.use(
    (response) => {
      const startedAt = (response.config as TimedConfig).__loggedAtMs;
      const tookMs = startedAt === undefined ? null : Math.round(performance.now() - startedAt);
      console.groupCollapsed(
        `%c← [${label}] ${response.status} ${fullUrl(response.config)}${tookMs === null ? '' : ` (${tookMs}ms)`}`,
        'color:#15803D;font-weight:600',
      );
      console.log('URL:', baseUrl(response.config));
      console.log('Query params:', response.config.params ?? {});
      console.log('Response payload:', response.data);
      console.groupEnd();
      return response;
    },
    (error: unknown) => {
      if (isAxiosError(error)) {
        const config = error.config;
        const startedAt = config ? (config as TimedConfig).__loggedAtMs : undefined;
        const tookMs = startedAt === undefined ? null : Math.round(performance.now() - startedAt);
        console.groupCollapsed(
          `%c✕ [${label}] ${error.response?.status ?? error.code ?? 'ERROR'} ${config ? fullUrl(config) : '(no request config)'}${tookMs === null ? '' : ` (${tookMs}ms)`}`,
          'color:#DC2626;font-weight:600',
        );
        if (config) {
          console.log('URL:', baseUrl(config));
          console.log('Query params:', config.params ?? {});
        }
        console.log('Response payload:', error.response?.data ?? error.message);
        console.groupEnd();
      }
      throw error;
    },
  );
}
