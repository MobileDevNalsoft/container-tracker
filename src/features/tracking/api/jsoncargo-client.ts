// A dedicated axios instance for the JSONCargo third-party tracking API —
// deliberately NOT the shared app `httpClient`. That client's baseURL is
// fixed to this app's own backend (`/api`) and its auth interceptor stamps
// OUR session token, neither of which applies to a third-party integration
// with its own API-key auth and no session concept.
//
// The API key itself is NEVER read here or anywhere client-side: baseURL is
// a relative path this app's own origin serves, and the credential is
// attached server-side — by vite.config.ts's dev proxy in development, and by
// docker-nginx.conf's /jsoncargo-api/ location in a container deploy. See
// SKILL.md's "never send a credential to the browser" rule (react-bootstrap).
import axios from 'axios';
import type { AxiosInstance } from 'axios';
import { installLoggingInterceptor } from '@/shared/api/logging-interceptor';
import { installRetryInterceptor } from '@/shared/api/retry-interceptor';

export const JSONCARGO_BASE_PATH = '/jsoncargo-api/api/v1';

export const jsonCargoClient: AxiosInstance = axios.create({
  baseURL: JSONCARGO_BASE_PATH,
  timeout: 15_000,
  headers: { Accept: 'application/json' },
});

// Reuse the same idempotent-GET retry policy as the app's own client — every
// endpoint this integration calls is a GET, so the default (GET/HEAD/OPTIONS
// only) is exactly right with no extra configuration.
installRetryInterceptor(jsonCargoClient);

// Console-traces every request/response against this third-party integration
// — installed after retry, same reasoning as the app's own http-client.ts.
installLoggingInterceptor(jsonCargoClient, 'jsoncargo');
