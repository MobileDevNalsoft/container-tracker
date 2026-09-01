import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { findNearbyPorts, getContainersByBillOfLading, getLiveContainer, getVesselPositionByName, resolvePortByName } from './jsoncargo.api';
import type { VesselPositionResult } from './jsoncargo.api';
import type { BillOfLadingContainers, LiveContainerSnapshot, NearbyPort } from './jsoncargo.transformers';
import type { JsonCargoShippingLine } from './jsoncargo.types';

export function liveContainerQueryKey(trackingNumber: string, shippingLine: string): unknown[] {
  return ['jsoncargo', 'container', trackingNumber, shippingLine];
}

/** Live current-status/ETA/vessel lookup for one container, via JSONCargo.
 * `enabled` gates the fetch until both a tracking number and a resolved
 * carrier are known — there is no meaningful partial request to make. */
export function useLiveContainer(
  trackingNumber: string,
  shippingLine: JsonCargoShippingLine | null,
  enabled: boolean,
): UseQueryResult<LiveContainerSnapshot> {
  return useQuery({
    queryKey: liveContainerQueryKey(trackingNumber, shippingLine ?? 'UNRESOLVED'),
    queryFn: ({ signal }) => getLiveContainer(trackingNumber, shippingLine!, { signal }),
    enabled: enabled && !!shippingLine && !!trackingNumber,
    // A carrier's tracking snapshot is worth treating as fresher than this
    // app's other 30s default — it's an explicit, user-triggered lookup of
    // paid-quota data, not a background dashboard refresh.
    staleTime: 60_000,
  });
}

/** Resolves a vessel's live position from its name — costs TWO real API
 * calls (Vessel Finder + Basic Vessel Tracking) against a limited monthly
 * quota, so this is cached longer than the container lookup itself: an AIS
 * position that's a few minutes stale is still meaningfully "current" for a
 * map, and re-fetching every time someone revisits a detail page would burn
 * quota for no visible benefit. */
export function useVesselPositionByName(
  vesselName: string | null,
  enabled: boolean,
): UseQueryResult<VesselPositionResult | null> {
  return useQuery({
    queryKey: ['jsoncargo', 'vessel-position', vesselName ?? 'NONE'],
    queryFn: ({ signal }) => getVesselPositionByName(vesselName!, { signal }),
    enabled: enabled && !!vesselName,
    staleTime: 5 * 60_000,
  });
}

/** Real charted places near a resolved vessel position, for map context.
 * Coordinates are rounded to 2 decimal places (~1km) BEFORE they reach
 * either the query key or the request itself — not just the key — so tiny
 * AIS jitter between polls can't bust the cache and re-spend quota for what
 * is, for a 50km search radius, the same position. */
export function useNearbyPorts(lat: number | null, lon: number | null, enabled: boolean): UseQueryResult<NearbyPort[]> {
  const roundedLat = lat != null ? Math.round(lat * 100) / 100 : null;
  const roundedLon = lon != null ? Math.round(lon * 100) / 100 : null;
  return useQuery({
    queryKey: ['jsoncargo', 'nearby-ports', roundedLat, roundedLon],
    queryFn: ({ signal }) => findNearbyPorts(roundedLat!, roundedLon!, { signal }),
    enabled: enabled && roundedLat != null && roundedLon != null,
    staleTime: 10 * 60_000,
  });
}

/** Resolves a named port's real coordinates, for the origin/destination
 * markers and route line on the live map. Cached for a full day: unlike a
 * vessel's position, a port's location is permanent reference data, so
 * there is no meaningful staleness to protect against — only quota to
 * avoid re-spending on a value that cannot have changed. */
export function usePortByName(name: string | null, enabled: boolean): UseQueryResult<NearbyPort | null> {
  return useQuery({
    queryKey: ['jsoncargo', 'port-by-name', name ?? 'NONE'],
    queryFn: ({ signal }) => resolvePortByName(name!, { signal }),
    enabled: enabled && !!name,
    staleTime: 24 * 60 * 60_000,
  });
}

/** Resolves the containers listed under a bill of lading — the search itself
 * is an explicit, user-triggered lookup like `useLiveContainer`, so it gets
 * the same 60s staleTime rather than the longer caches reserved for
 * reference data that can't change. */
export function useContainersByBillOfLading(
  billOfLading: string,
  shippingLine: JsonCargoShippingLine | null,
  enabled: boolean,
): UseQueryResult<BillOfLadingContainers> {
  return useQuery({
    queryKey: ['jsoncargo', 'bol', billOfLading, shippingLine ?? 'UNRESOLVED'],
    queryFn: ({ signal }) => getContainersByBillOfLading(billOfLading, shippingLine!, { signal }),
    enabled: enabled && !!shippingLine && !!billOfLading,
    staleTime: 60_000,
  });
}
