// Vercel Serverless Function — the server-side bridge to the ORDS API (Oracle
// REST Data Services over the OTM database). The browser only ever talks to
// this app's own origin, so ORDS needs no CORS setup, and nothing beyond the
// endpoints this app uses is reachable through it.
//
// THE ALLOWLIST: each ORDS template this app calls, and the one method it
// accepts. Everything else is refused before ORDS is contacted — including a
// GET-only endpoint called with POST, and vice versa.
//
// Same fixed-route + query-param shape as jsoncargo-api.ts (see its note on
// why a [...path] catch-all 404s on Vercel): vercel.json rewrites
// /otm-api/<endpoint> to /api/otm-api?otmPath=<endpoint>.
//
// vite.config.ts mounts `proxyOrdsRequest` as dev-server middleware, so
// `npm run dev` runs this exact code rather than a look-alike proxy.
import type { IncomingMessage, ServerResponse } from 'node:http';

/** ORDS templates on the zamil_otm module this app may call, and their method. */
export const ORDS_ALLOWED_ENDPOINTS: ReadonlyMap<string, 'GET' | 'POST'> = new Map([
  ['getDoorToDoorShipments', 'GET'],
  ['startDoorToDoorTracking', 'POST'],
]);

/** Generous for the small JSON bodies this app sends; anything bigger is not ours. */
const MAX_BODY_BYTES = 16 * 1024;

export interface OrdsProxyConfig {
  /** The ORDS module's base URL, e.g. https://<host>/ords/<schema>/<module-base> */
  baseUrl: string;
}

type EnvSource = Record<string, string | undefined>;

const ENV_KEYS = ['ORDS_BASE_URL'] as const;

export function readOrdsProxyConfig(env: EnvSource): { config: OrdsProxyConfig } | { missing: string[] } {
  const missing = ENV_KEYS.filter((key) => !env[key]);
  if (missing.length) return { missing };
  return { config: { baseUrl: env.ORDS_BASE_URL! } };
}

/** The upstream URL for an allowlisted endpoint, or null for anything else. */
export function buildOrdsUpstreamUrl(config: OrdsProxyConfig, endpoint: string, query: URLSearchParams): string | null {
  if (!ORDS_ALLOWED_ENDPOINTS.has(endpoint)) return null;
  const search = query.toString();
  return `${config.baseUrl.replace(/\/+$/, '')}/${endpoint}${search ? `?${search}` : ''}`;
}

// `{"error":{"message":...}}` is the shape shared/api/api-error.ts already
// reads, so a proxy-side failure surfaces through the normal client error path.
function sendError(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message } }));
}

/** The request body as text, or null when it is over MAX_BODY_BYTES. Vercel's
 * Node runtime may already have parsed it onto `req.body` (and consumed the
 * stream doing so); the dev server has not, so both are handled. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const parsed = (req as IncomingMessage & { body?: unknown }).body;
  let text: string;
  if (typeof parsed === 'string') text = parsed;
  else if (Buffer.isBuffer(parsed)) text = parsed.toString('utf8');
  else if (parsed && typeof parsed === 'object') text = JSON.stringify(parsed);
  else {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > MAX_BODY_BYTES) return null;
      chunks.push(buffer);
    }
    text = Buffer.concat(chunks).toString('utf8');
  }
  return Buffer.byteLength(text) > MAX_BODY_BYTES ? null : text;
}

/** Forwards one browser request to ORDS. `endpoint` and `query` come from
 * the caller because Vercel (rewrite param) and the dev server (mount path)
 * carry the endpoint differently. */
export async function proxyOrdsRequest(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
  endpoint: string,
  query: URLSearchParams,
): Promise<void> {
  const read = readOrdsProxyConfig(env);
  if ('missing' in read) {
    sendError(res, 500, `The ORDS proxy is not configured — set ${read.missing.join(', ')} on the server.`);
    return;
  }

  const upstreamUrl = buildOrdsUpstreamUrl(read.config, endpoint, query);
  if (!upstreamUrl) {
    sendError(res, 404, 'That ORDS endpoint is not exposed by this app.');
    return;
  }

  const method = ORDS_ALLOWED_ENDPOINTS.get(endpoint)!;
  if (req.method !== method) {
    sendError(res, 405, 'Method not allowed.');
    return;
  }

  let body: string | undefined;
  if (method === 'POST') {
    let text: string | null;
    try {
      text = await readBody(req);
    } catch {
      // Vercel's lazy body parser throws on malformed JSON.
      sendError(res, 400, 'The request body could not be read.');
      return;
    }
    if (text === null) {
      sendError(res, 413, 'The request body is too large.');
      return;
    }
    body = text;
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers: {
        accept: 'application/json',
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      body,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
    res.end(text);
  } catch {
    sendError(res, 502, 'Could not reach the ORDS server.');
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const incoming = new URL(req.url ?? '', 'http://placeholder');
  const endpoint = incoming.searchParams.get('otmPath') ?? '';
  incoming.searchParams.delete('otmPath');
  await proxyOrdsRequest(req, res, process.env, endpoint, incoming.searchParams);
}
