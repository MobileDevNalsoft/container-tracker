// A dedicated axios instance for Naqleen's ORDS API (the OTM database's REST
// layer) — deliberately NOT the shared app `httpClient`, for the same reasons
// as jsoncargo-client.ts: that client's auth interceptor stamps a session
// token this backend doesn't use, and its `/api` base collides with Vercel's
// functions directory.
//
// baseURL is a relative path this app's own origin serves; api/otm-api.ts
// forwards allowlisted calls to ORDS server-side — in dev via
// vite.config.ts's middleware, deployed via the Vercel function.
import axios from 'axios';
import type { AxiosInstance } from 'axios';
import { installLoggingInterceptor } from '@/shared/api/logging-interceptor';
import { installRetryInterceptor } from '@/shared/api/retry-interceptor';

export const OTM_BASE_PATH = '/otm-api';

export const otmClient: AxiosInstance = axios.create({
  baseURL: OTM_BASE_PATH,
  timeout: 30_000,
  headers: { Accept: 'application/json' },
});

installRetryInterceptor(otmClient);
installLoggingInterceptor(otmClient, 'otm-ords');
