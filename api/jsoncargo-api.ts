// Vercel Serverless Function — the production equivalent of vite.config.ts's
// dev-time proxy for JSONCargo. Same reason that proxy exists: JSONCARGO_API_KEY
// must never reach the browser, so something server-side has to attach it.
// vercel.json's rewrites CANNOT do this by themselves — a rewrite can only
// redirect a URL, it has no way to inject a request header — so this
// function exists specifically to do the one thing a static rewrite can't:
// read the key from process.env (a real Vercel env var, never shipped to the
// client) and stamp it onto the outgoing request to api.jsoncargo.com.
//
// NOT a `[...path].ts` dynamic catch-all — confirmed empirically against this
// exact project that a 2+ segment request to a bracket catch-all route 404s
// at Vercel's platform level even though the function is deployed and a
// single-segment request to the same route works fine. Rather than depend on
// undocumented catch-all segment-depth behavior, this is ONE fixed,
// non-dynamic route (no brackets, so no segment-depth question exists at
// all), and the real upstream path/query travels in via a query param —
// see vercel.json's rewrite, which packs it into `jsoncargoPath`.
//
// Deliberately plain Node types, not @vercel/node's VercelRequest/Response —
// this repo has no dependency on that package, and Vercel's Node.js runtime
// passes a request/response compatible with node:http's own types, so
// nothing beyond @types/node (already a devDependency) is needed.
import type { IncomingMessage, ServerResponse } from 'node:http';

const JSONCARGO_ORIGIN = 'https://api.jsoncargo.com';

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

  // `jsoncargoPath` carries the real upstream path (e.g.
  // "api/v1/containers/MSKU5825057/", trailing slash included — the
  // container endpoint 301s and silently drops the query string without it,
  // see jsoncargo.api.ts's "Trailing slash is REQUIRED" note). Every other
  // incoming query param (shipping_line, lat, lon, ...) is a real JSONCargo
  // param and gets forwarded as-is; only `jsoncargoPath` itself is stripped
  // before forwarding, since JSONCargo has no idea what that param means.
  const incoming = new URL(req.url ?? '', 'http://placeholder');
  const jsoncargoPath = incoming.searchParams.get('jsoncargoPath') ?? '';
  incoming.searchParams.delete('jsoncargoPath');
  const upstreamUrl = `${JSONCARGO_ORIGIN}/${jsoncargoPath}${incoming.search}`;

  try {
    const upstream = await fetch(upstreamUrl, {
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
