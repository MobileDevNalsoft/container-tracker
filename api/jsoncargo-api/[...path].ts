// Vercel Serverless Function — the production equivalent of vite.config.ts's
// dev-time proxy for JSONCargo. Same reason that proxy exists: JSONCARGO_API_KEY
// must never reach the browser, so something server-side has to attach it.
// vercel.json's rewrites CANNOT do this by themselves — a rewrite can only
// redirect a URL, it has no way to inject a request header — so this
// function exists specifically to do the one thing a static rewrite can't:
// read the key from process.env (a real Vercel env var, never shipped to the
// client) and stamp it onto the outgoing request to api.jsoncargo.com.
//
// Deliberately plain Node types, not @vercel/node's VercelRequest/Response —
// this repo has no dependency on that package, and Vercel's Node.js runtime
// passes a request/response compatible with node:http's own types, so
// nothing beyond @types/node (already a devDependency) is needed.
import type { IncomingMessage, ServerResponse } from 'node:http';

const JSONCARGO_ORIGIN = 'https://api.jsoncargo.com';
// Matches this function's own route — vercel.json rewrites the browser's
// `/jsoncargo-api/...` to `/api/jsoncargo-api/...`, which is what actually
// invokes this file. Stripped via plain string slicing, not the catch-all's
// parsed `path` segments: Vercel's `[...path]` array drops an incoming
// request's trailing slash, and the container endpoint 301s on a missing
// trailing slash in a way that silently loses the query string (see the
// same note in jsoncargo.api.ts) — reading `req.url` directly is the only
// way to forward the exact path the browser asked for, slash included.
const FUNCTION_PREFIX = '/api/jsoncargo-api';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.writeHead(405, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { title: 'Method not allowed' } }));
    return;
  }

  const apiKey = process.env.JSONCARGO_API_KEY;
  if (!apiKey) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { title: 'JSONCARGO_API_KEY is not configured on the server' } }));
    return;
  }

  const incomingUrl = req.url ?? '';
  const upstreamPath = incomingUrl.startsWith(FUNCTION_PREFIX) ? incomingUrl.slice(FUNCTION_PREFIX.length) : incomingUrl;

  try {
    const upstream = await fetch(`${JSONCARGO_ORIGIN}${upstreamPath}`, {
      method: 'GET',
      headers: { 'x-api-key': apiKey, accept: 'application/json' },
    });
    const body = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
    res.end(body);
  } catch {
    // Mirrors the `{"error":{"title":...}}` shape asJsonCargoApiError already
    // knows how to read (jsoncargo.api.ts) — a network failure reaching
    // JSONCargo surfaces through the exact same client-side error path a
    // real JSONCargo error would, no special-casing needed downstream.
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { title: 'Could not reach JSONCargo' } }));
  }
}
