// The one place that talks to JSONCargo. Not a `BaseApiService` subclass:
// that base class resolves paths against the shared app `httpClient`'s fixed
// `/api` baseURL, which is the wrong host for a third-party integration with
// its own base path and no bearer-token auth — see jsoncargo-client.ts.
import { asApiError } from '@/shared/api/api-error';
import { jsonCargoClient } from './jsoncargo-client';
import { toLiveSnapshot, toNearbyPort, toVesselPosition } from './jsoncargo.transformers';
import type { LiveContainerSnapshot, NearbyPort, VesselPosition } from './jsoncargo.transformers';
import { PORT_FINDER_MAX_RADIUS_KM } from './jsoncargo.types';
import type {
  JsonCargoContainerDto,
  JsonCargoPortDto,
  JsonCargoShippingLine,
  JsonCargoVesselBasicDto,
  JsonCargoVesselFinderDto,
} from './jsoncargo.types';

export interface GetLiveContainerOptions {
  signal?: AbortSignal;
}

// The real API wraps every response in {"data": {...}} — undocumented, found
// by calling the live endpoint with a real key. Trusting the published field
// list without the wrapper would have silently read `undefined` for every
// field forever, since axios/JSON never errors on "wrong shape," only on
// "not JSON."
interface JsonCargoEnvelope<T> {
  data: T;
}

/** Fetches current status/ETA/vessel for one container number from
 * JSONCargo. Never sees an AxiosError above this function — every failure
 * (404 unknown container, 429 plan quota exhausted, network) leaves here as
 * the same `ApiError` the rest of the app's API layer throws. */
export async function getLiveContainer(
  trackingNumber: string,
  shippingLine: JsonCargoShippingLine,
  options: GetLiveContainerOptions = {},
): Promise<LiveContainerSnapshot> {
  try {
    // Trailing slash is REQUIRED — omitting it 301s (Django-style
    // APPEND_SLASH), which drops the query string entirely on redirect and
    // silently returns unfiltered/wrong data instead of erroring. Also
    // undocumented; also found only by calling the real endpoint.
    const response = await jsonCargoClient.get<JsonCargoEnvelope<JsonCargoContainerDto>>(
      `/containers/${encodeURIComponent(trackingNumber)}/`,
      { params: { shipping_line: shippingLine }, signal: options.signal },
    );
    return toLiveSnapshot(trackingNumber, response.data.data);
  } catch (error) {
    throw asApiError(error);
  }
}

interface JsonCargoPagedEnvelope<T> {
  data: T[];
  pagination?: { total?: number };
}

/** Resolves a vessel's live lat/lon from its NAME — the only vessel
 * identifier the container endpoint returns. Two real calls: Vessel Finder
 * (name -> IMO) then Basic Vessel Tracking (IMO -> position), confirmed
 * against the real API. Unlike the container endpoint, both of these want NO
 * trailing slash — confirmed separately; the two endpoints are inconsistent
 * with each other, not a typo here.
 *
 * Name matching is inherently approximate: a generic or misspelled AIS name
 * could match zero or multiple vessels. Zero matches resolves to null (no
 * position to show, not an error). Multiple matches takes the first — there
 * is no stronger signal available from a name-only search — and the caller
 * is expected to label the result as approximate when `matchCount > 1`. */
export interface VesselPositionResult {
  position: VesselPosition;
  matchCount: number;
}

export async function getVesselPositionByName(
  vesselName: string,
  options: GetLiveContainerOptions = {},
): Promise<VesselPositionResult | null> {
  try {
    const finderResponse = await jsonCargoClient.get<JsonCargoPagedEnvelope<JsonCargoVesselFinderDto>>('/vessel/finder', {
      params: { name: vesselName },
      signal: options.signal,
    });
    const matches = finderResponse.data.data;
    const match = matches[0];
    const identifier = match?.imo || match?.mmsi || match?.uuid;
    if (!match || !identifier) return null;

    const identifierParam = match.imo ? { imo: match.imo } : match.mmsi ? { mmsi: match.mmsi } : { uuid: match.uuid };
    const basicResponse = await jsonCargoClient.get<JsonCargoEnvelope<JsonCargoVesselBasicDto>>('/vessel/basic', {
      params: identifierParam,
      signal: options.signal,
    });
    const position = toVesselPosition(basicResponse.data.data);
    if (!position) return null;
    return { position, matchCount: matches.length };
  } catch (error) {
    throw asApiError(error);
  }
}

/** Real charted places (ports, marinas, river terminals — not just major
 * seaports, per the real API's own examples) within `radiusKm` of a point.
 * An empty result is common and legitimate: a vessel mid-ocean can be
 * genuinely more than 50km from anything charted, and the API confirms this
 * with a normal 200/empty-array response rather than an error. `radiusKm` is
 * clamped to `PORT_FINDER_MAX_RADIUS_KM` — sending more doesn't return more,
 * it fails the whole request. */
export async function findNearbyPorts(
  lat: number,
  lon: number,
  options: GetLiveContainerOptions = {},
): Promise<NearbyPort[]> {
  try {
    const response = await jsonCargoClient.get<JsonCargoPagedEnvelope<JsonCargoPortDto>>('/port/find', {
      params: { lat, lon, radius: PORT_FINDER_MAX_RADIUS_KM },
      signal: options.signal,
    });
    return response.data.data.map(toNearbyPort).filter((p): p is NearbyPort => !!p);
  } catch (error) {
    throw asApiError(error);
  }
}

/** Container endpoint names arrive as "City, XX" (e.g. "Aliaga, TR") but
 * Port Finder's name search wants the bare port/city name — confirmed
 * against the real API: searching "Aliaga, TR" as one string finds nothing,
 * "Aliaga" finds exactly the one real port. */
export function cleanPortSearchName(rawName: string): string {
  return rawName.split(',')[0]!.trim();
}

/** Resolves a port's real coordinates by name, for drawing the origin/
 * destination markers and route line on the live map — the container
 * endpoint gives port NAMES, never coordinates. Same ambiguity caveat as
 * vessel name matching: takes the first match, null on zero matches. */
export async function resolvePortByName(
  rawName: string,
  options: GetLiveContainerOptions = {},
): Promise<NearbyPort | null> {
  try {
    const response = await jsonCargoClient.get<JsonCargoPagedEnvelope<JsonCargoPortDto>>('/port/find', {
      params: { name: cleanPortSearchName(rawName) },
      signal: options.signal,
    });
    const match = response.data.data[0];
    return match ? toNearbyPort(match) : null;
  } catch (error) {
    throw asApiError(error);
  }
}
