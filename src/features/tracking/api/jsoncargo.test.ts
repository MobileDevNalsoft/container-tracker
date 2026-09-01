// Proves the JSONCargo integration actually WORKS at runtime — compiling only
// proved the DTO/transformer types line up, which is a different claim than
// "a real HTTP response maps to the right snapshot" or "a 404 becomes the
// same ApiError shape the rest of the app already knows how to render."
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/api/api-error';
import { getLiveContainer, getVesselPositionByName } from './jsoncargo.api';
import { isEmptyLiveSnapshot, toLiveSnapshot } from './jsoncargo.transformers';
import { shippingLineForCarrierName } from './jsoncargo.types';
import type { JsonCargoContainerDto } from './jsoncargo.types';

describe('shippingLineForCarrierName', () => {
  it('resolves every carrier this app already knows a JSONCargo shipping_line for', () => {
    expect(shippingLineForCarrierName('MSC')).toBe('MSC');
    expect(shippingLineForCarrierName('Maersk')).toBe('MAERSK');
    expect(shippingLineForCarrierName('Hapag-Lloyd')).toBe('HAPAG_LLOYD');
    expect(shippingLineForCarrierName('CMA CGM')).toBe('CMA_CGM');
  });

  it('returns null for carriers JSONCargo does not support', () => {
    expect(shippingLineForCarrierName('OOCL')).toBeNull();
    expect(shippingLineForCarrierName('Hamburg Süd')).toBeNull();
    expect(shippingLineForCarrierName('Not A Real Carrier')).toBeNull();
  });
});

describe('toLiveSnapshot', () => {
  it('maps the documented DTO fields and nulls out anything absent', () => {
    const dto: JsonCargoContainerDto = {
      container_status: 'Empty received at CY',
      shipping_line_name: 'MSC',
      loading_port: 'CNSHA',
      discharging_port: 'INNSA',
      eta_final_destination: '2026-08-06T00:00:00Z',
      current_vessel_name: 'MSC SEATTLE',
      current_voyage_number: '311W',
      last_updated: '2026-08-03T05:00:00Z',
    };
    const snapshot = toLiveSnapshot('MSCU7314020', dto);
    expect(snapshot).toMatchObject({
      containerNo: 'MSCU7314020',
      status: 'Empty received at CY',
      carrierName: 'MSC',
      loadingPort: 'CNSHA',
      dischargingPort: 'INNSA',
      etaFinalDestination: '2026-08-06T00:00:00Z',
      currentVessel: 'MSC SEATTLE',
      currentVoyage: '311W',
    });
    // Fields the DTO never sent must come back null, not undefined —
    // undefined silently vanishes from a `filter(Boolean)` render check the
    // same way null does, but null is the honest "the API didn't say" value.
    expect(snapshot.billOfLading).toBeNull();
    expect(snapshot.shippedFrom).toBeNull();
  });

  it('treats the API\'s "None None None" placeholder as absent, not real data', () => {
    // Verbatim shape confirmed against a real container queried under the
    // wrong carrier — the API fills unset location fields with this instead
    // of omitting them or sending null.
    const snapshot = toLiveSnapshot('BMOU2118524', {
      container_type: '',
      container_status: null as unknown as string,
      shipped_from: 'None None None',
      shipped_to: 'None None None',
      last_location: 'None None None',
      loading_port: '  ',
      discharging_port: '  ',
    });
    expect(snapshot.shippedFrom).toBeNull();
    expect(snapshot.shippedTo).toBeNull();
    expect(snapshot.lastLocation).toBeNull();
    expect(snapshot.loadingPort).toBeNull();
    expect(snapshot.dischargingPort).toBeNull();
    expect(isEmptyLiveSnapshot(snapshot)).toBe(true);
  });

  it('does not flag a real, populated response as empty', () => {
    const snapshot = toLiveSnapshot('BMOU2118524', {
      container_status: 'Empty received at CY',
      current_vessel_name: null as unknown as string,
      last_vessel_name: 'MSC ALIYA',
      loading_port: 'Aliaga, TR',
      discharging_port: 'Jeddah, SA',
    });
    expect(isEmptyLiveSnapshot(snapshot)).toBe(false);
  });
});

const server = setupServer();

describe('getLiveContainer', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('fetches and transforms a real response, sending shipping_line as a query param', async () => {
    // Path needs the trailing slash and the response needs the {data:{...}}
    // envelope — both confirmed against the real API with a real key; the
    // published docs mention neither.
    let capturedUrl: URL | undefined;
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ request, params }) => {
        capturedUrl = new URL(request.url);
        expect(params.no).toBe('MSCU7314020');
        return HttpResponse.json({
          data: {
            container_status: 'On water',
            shipping_line_name: 'MSC',
            current_vessel_name: 'MSC SEATTLE',
          } satisfies JsonCargoContainerDto,
        });
      }),
    );

    const snapshot = await getLiveContainer('MSCU7314020', 'MSC');
    expect(snapshot.status).toBe('On water');
    expect(snapshot.currentVessel).toBe('MSC SEATTLE');
    expect(capturedUrl?.searchParams.get('shipping_line')).toBe('MSC');
  });

  it('maps a 404 (unknown container) to the same ApiError shape the rest of the app uses', async () => {
    // Real shape confirmed live: {"error":{"title":...}}, never
    // {"message":...} — see asJsonCargoApiError's own test below for the
    // extraction itself; this test only needs `.kind` to be right.
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json(
          { error: { title: 'Container with tracking number BOGU0000000 does not exist for MSC provider.' } },
          { status: 404 },
        ),
      ),
    );

    await expect(getLiveContainer('BOGU0000000', 'MSC')).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).detail.kind).toBe('notFound');
      return true;
    });
  });

  it('maps a 429 (plan quota exhausted) to the rate-limited ApiError kind', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ error: { title: 'Monthly call limit reached' } }, { status: 429 }),
      ),
    );

    await expect(getLiveContainer('MSCU7314020', 'MSC')).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).detail.kind).toBe('rateLimited');
      return true;
    });
  });

  it('surfaces JSONCargo\'s real error.title as the message, not a generic fallback', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json(
          { error: { title: 'Container with tracking number BOGU0000000 does not exist for MSC provider.' } },
          { status: 404 },
        ),
      ),
    );

    await expect(getLiveContainer('BOGU0000000', 'MSC')).rejects.toSatisfy((e: unknown) => {
      expect((e as ApiError).detail.message).toBe(
        'Container with tracking number BOGU0000000 does not exist for MSC provider.',
      );
      return true;
    });
  });

  it('prefers a string error.details over error.title, but falls back to title when details is an object', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('shipping_line') === 'MSC') {
          return HttpResponse.json(
            { error: { title: 'Response error', details: 'Could not retrieve container ids. Check for typos.' } },
            { status: 404 },
          );
        }
        return HttpResponse.json({ error: { title: 'Response error', details: { name: ['required'] } } }, { status: 400 });
      }),
    );

    await expect(getLiveContainer('X', 'MSC')).rejects.toSatisfy((e: unknown) => {
      expect((e as ApiError).detail.message).toBe('Could not retrieve container ids. Check for typos.');
      return true;
    });
    await expect(getLiveContainer('X', 'CMA_CGM')).rejects.toSatisfy((e: unknown) => {
      expect((e as ApiError).detail.message).toBe('Response error');
      return true;
    });
  });
});

describe('getVesselPositionByName', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('chains Vessel Finder (name -> imo) into Basic Vessel Tracking (imo -> lat/lon) — neither wants a trailing slash', async () => {
    server.use(
      // No trailing slash on either — confirmed against the real API, and
      // the opposite of what the container endpoint wants. Registering
      // these WITHOUT a slash means a regression back to appending one
      // (copy-paste from getLiveContainer) fails this test with a 404.
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/finder', ({ request }) => {
        expect(new URL(request.url).searchParams.get('name')).toBe('MSC ALIYA');
        return HttpResponse.json({
          data: [{ uuid: 'u-1', name: 'MSC ALIYA', mmsi: '636019215', imo: '9842097' }],
          pagination: { total: 1 },
        });
      }),
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/basic', ({ request }) => {
        expect(new URL(request.url).searchParams.get('imo')).toBe('9842097');
        return HttpResponse.json({
          data: { name: 'MSC ALIYA', imo: '9842097', lat: 14.774303, lon: -62.526375, speed: 16.8, course: 108, destination: 'PECEM' },
        });
      }),
    );

    const result = await getVesselPositionByName('MSC ALIYA');
    expect(result).not.toBeNull();
    expect(result?.position.lat).toBe(14.774303);
    expect(result?.position.lon).toBe(-62.526375);
    expect(result?.position.destination).toBe('PECEM');
    expect(result?.matchCount).toBe(1);
  });

  it('resolves to null, not an error, when the vessel name matches nothing', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/finder', () =>
        HttpResponse.json({ data: [], pagination: { total: 0 } }),
      ),
    );

    const result = await getVesselPositionByName('SOME UNKNOWN VESSEL');
    expect(result).toBeNull();
  });

  it('flags matchCount > 1 so the UI can label the result approximate', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/finder', () =>
        HttpResponse.json({
          data: [
            { uuid: 'u-1', name: 'PACIFIC STAR', imo: '1111111' },
            { uuid: 'u-2', name: 'PACIFIC STAR', imo: '2222222' },
          ],
          pagination: { total: 2 },
        }),
      ),
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/basic', () =>
        HttpResponse.json({ data: { name: 'PACIFIC STAR', imo: '1111111', lat: 1, lon: 2 } }),
      ),
    );

    const result = await getVesselPositionByName('PACIFIC STAR');
    expect(result?.matchCount).toBe(2);
  });
});
