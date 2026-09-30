// @vitest-environment node
//
// The ORDS proxy is the only way this app reaches ORDS, so what it refuses to
// forward matters as much as what it forwards.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxyOrdsRequest } from './otm-api';

const ENV = { ORDS_BASE_URL: 'https://ords.example.test/ords/xxotm/zamil-test/' };
const BASE = 'https://ords.example.test/ords/xxotm/zamil-test';

interface Captured {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

function fakeRes(): { res: ServerResponse; out: Captured } {
  const out: Captured = {};
  const res = {
    writeHead(status: number, headers: Record<string, string>) {
      out.status = status;
      out.headers = headers;
      return this;
    },
    end(body: string) {
      out.body = body;
    },
  } as unknown as ServerResponse;
  return { res, out };
}

/** A request whose body arrives as a stream, like the dev server's. */
function fakeReq(method = 'GET', body?: string): IncomingMessage {
  return Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(body)]), { method }) as unknown as IncomingMessage;
}

function okFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => new Response('{"response_code":200,"data":[]}', { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('proxyOrdsRequest', () => {
  it('forwards an allowlisted GET with its query', async () => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq(), res, ENV, 'getDoorToDoorShipments', new URLSearchParams('searchText=MSCU'));

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/getDoorToDoorShipments?searchText=MSCU`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(out.status).toBe(200);
    expect(out.body).toBe('{"response_code":200,"data":[]}');
  });

  it('forwards an allowlisted POST with its JSON body', async () => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();
    const body = '{"shipment_nbr":"SH1","container_nbr":"MSCU3486464","shipping_line":"MSC"}';

    await proxyOrdsRequest(fakeReq('POST', body), res, ENV, 'startDoorToDoorTracking', new URLSearchParams());

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/startDoorToDoorTracking`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(body);
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(out.status).toBe(200);
  });

  it('forwards a body Vercel has already parsed onto req.body', async () => {
    const fetchMock = okFetch();
    const { res } = fakeRes();
    const req = Object.assign(fakeReq('POST'), { body: { shipment_nbr: 'SH1', shipping_line: 'MSC' } });

    await proxyOrdsRequest(req, res, ENV, 'startDoorToDoorTracking', new URLSearchParams());

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('{"shipment_nbr":"SH1","shipping_line":"MSC"}');
  });

  it('refuses any endpoint that is not allowlisted, without calling ORDS', async () => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq('POST', '{}'), res, ENV, 'postStuffingContainer', new URLSearchParams());

    expect(out.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['POST to the GET-only list', 'POST', 'getDoorToDoorShipments'],
    ['GET to the POST-only tracking starter', 'GET', 'startDoorToDoorTracking'],
  ])('refuses %s', async (_label, method, endpoint) => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq(method, method === 'POST' ? '{}' : undefined), res, ENV, endpoint, new URLSearchParams());

    expect(out.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an oversized body without calling ORDS', async () => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq('POST', 'x'.repeat(17 * 1024)), res, ENV, 'startDoorToDoorTracking', new URLSearchParams());

    expect(out.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the missing setting instead of calling ORDS unconfigured', async () => {
    const fetchMock = okFetch();
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq(), res, {}, 'getDoorToDoorShipments', new URLSearchParams());

    expect(out.status).toBe(500);
    expect(JSON.parse(out.body!)).toEqual({ error: { message: 'The ORDS proxy is not configured — set ORDS_BASE_URL on the server.' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 502 when ORDS cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))));
    const { res, out } = fakeRes();

    await proxyOrdsRequest(fakeReq(), res, ENV, 'getDoorToDoorShipments', new URLSearchParams());

    expect(out.status).toBe(502);
  });
});
