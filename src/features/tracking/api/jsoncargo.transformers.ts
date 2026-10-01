// Maps JSONCargo's wire DTO to the shape the UI actually renders. Kept
// distinct from this app's own `ContainerRecord` (domain/types.ts): that type
// models a full 17-milestone lifecycle with reconciled multi-source events,
// which JSONCargo's "current status + next/last location" response cannot
// populate — presenting it as a ContainerRecord would silently invent data
// the API never returned.
import type { TrackedSnapshot } from '../domain/types';
import type { JsonCargoBolDto, JsonCargoContainerDto, JsonCargoPortDto, JsonCargoVesselBasicDto } from './jsoncargo.types';

export interface LiveContainerSnapshot {
  containerNo: string;
  status: string | null;
  carrierName: string | null;
  billOfLading: string | null;
  loadingPort: string | null;
  dischargingPort: string | null;
  shippedFrom: string | null;
  shippedTo: string | null;
  atdOrigin: string | null;
  etaFinalDestination: string | null;
  lastLocation: string | null;
  lastLocationTerminal: string | null;
  /** When the container was reported at `lastLocation`, as JSONCargo writes it. */
  lastLocationAt: string | null;
  nextLocation: string | null;
  currentVessel: string | null;
  currentVoyage: string | null;
  lastVessel: string | null;
  lastVoyage: string | null;
  customsClearance: string | null;
  lastUpdated: string | null;
}

// The real API fills unset location fields with a literal "None None None"
// (a Python None interpolated into a "{city} {region} {country}" template on
// their end) instead of omitting the field or sending null — confirmed
// against a real wrong-carrier lookup. Rendering that string verbatim would
// look like real data, so it's treated the same as absent.
const NONE_PLACEHOLDER_RE = /^(none\s*)+$/i;

function orNull(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || NONE_PLACEHOLDER_RE.test(trimmed)) return null;
  return trimmed;
}

export function toLiveSnapshot(containerNo: string, dto: JsonCargoContainerDto): LiveContainerSnapshot {
  return {
    containerNo,
    status: orNull(dto.container_status),
    carrierName: orNull(dto.shipping_line_name),
    billOfLading: orNull(dto.bill_of_lading),
    loadingPort: orNull(dto.loading_port),
    dischargingPort: orNull(dto.discharging_port),
    shippedFrom: orNull(dto.shipped_from),
    shippedTo: orNull(dto.shipped_to),
    atdOrigin: orNull(dto.atd_origin),
    etaFinalDestination: orNull(dto.eta_final_destination),
    lastLocation: orNull(dto.last_location),
    lastLocationTerminal: orNull(dto.last_location_terminal),
    lastLocationAt: orNull(dto.timestamp_of_last_location),
    nextLocation: orNull(dto.next_location),
    currentVessel: orNull(dto.current_vessel_name),
    currentVoyage: orNull(dto.current_voyage_number),
    lastVessel: orNull(dto.last_vessel_name),
    lastVoyage: orNull(dto.last_voyage_number),
    customsClearance: orNull(dto.customs_clearance),
    lastUpdated: orNull(dto.last_updated),
  };
}

/** True when the API answered 200 but every field that would actually mean
 * something is empty — confirmed to happen for a real container queried
 * under the WRONG carrier, rather than a 404. JSONCargo does not distinguish
 * "wrong carrier" from "no data yet" at the HTTP level, so this is the only
 * signal available to tell a caller their shipping_line guess was wrong. */
export function isEmptyLiveSnapshot(snapshot: LiveContainerSnapshot): boolean {
  return (
    !snapshot.status &&
    !snapshot.currentVessel &&
    !snapshot.lastVessel &&
    !snapshot.loadingPort &&
    !snapshot.dischargingPort &&
    !snapshot.shippedFrom &&
    !snapshot.shippedTo &&
    !snapshot.lastLocation &&
    !snapshot.nextLocation &&
    !snapshot.etaFinalDestination &&
    !snapshot.atdOrigin
  );
}

/** The slice of a live lookup worth keeping on a Track-page card, so the card
 * can show a last-known status without another JSONCargo call. Current vessel
 * beats last vessel, as everywhere else this data is shown. */
export function toTrackedSnapshot(snapshot: LiveContainerSnapshot, capturedAt: number): TrackedSnapshot {
  const vessel = snapshot.currentVessel
    ? `${snapshot.currentVessel}${snapshot.currentVoyage ? ` · ${snapshot.currentVoyage}` : ''}`
    : snapshot.lastVessel
      ? `${snapshot.lastVessel}${snapshot.lastVoyage ? ` · ${snapshot.lastVoyage}` : ''}`
      : null;
  return {
    status: snapshot.status,
    eta: snapshot.etaFinalDestination,
    vessel,
    lastLocation: snapshot.lastLocation,
    nextLocation: snapshot.nextLocation,
    lastUpdated: snapshot.lastUpdated,
    capturedAt,
  };
}

export interface VesselPosition {
  name: string | null;
  imo: string | null;
  lat: number;
  lon: number;
  speed: number | null;
  course: number | null;
  heading: number | null;
  destination: string | null;
  lastPositionUtc: string | null;
  etaUtc: string | null;
}

/** `lat`/`lon` are the one pair of fields this whole integration exists to
 * get — returns null rather than a snapshot with fake coordinates if either
 * is missing, so a caller can never accidentally plot (0, 0) as a real
 * position. */
export function toVesselPosition(dto: JsonCargoVesselBasicDto): VesselPosition | null {
  if (typeof dto.lat !== 'number' || typeof dto.lon !== 'number') return null;
  return {
    name: orNull(dto.name),
    imo: orNull(dto.imo),
    lat: dto.lat,
    lon: dto.lon,
    speed: typeof dto.speed === 'number' ? dto.speed : null,
    course: typeof dto.course === 'number' ? dto.course : null,
    heading: typeof dto.heading === 'number' ? dto.heading : null,
    destination: orNull(dto.destination),
    lastPositionUtc: orNull(dto.last_position_UTC),
    etaUtc: orNull(dto.eta_UTC),
  };
}

export interface NearbyPort {
  name: string;
  lat: number;
  lon: number;
  unlocode: string | null;
  type: string | null;
}

/** Drops any result missing a name or real coordinates — the API returns
 * `unlocode: ""` and `null` interchangeably for "none," per the real
 * Rotterdam-area response, so nothing here is trusted to be a non-empty
 * string just because it isn't `null`. */
export function toNearbyPort(dto: JsonCargoPortDto): NearbyPort | null {
  const name = orNull(dto.port_name);
  if (!name || typeof dto.lat !== 'number' || typeof dto.lon !== 'number') return null;
  return { name, lat: dto.lat, lon: dto.lon, unlocode: orNull(dto.unlocode), type: orNull(dto.port_type) };
}

export interface BillOfLadingContainers {
  billOfLading: string;
  carrierName: string | null;
  containerNumbers: string[];
  lastUpdated: string | null;
}

export function toBillOfLadingContainers(billOfLading: string, dto: JsonCargoBolDto): BillOfLadingContainers {
  return {
    billOfLading: orNull(dto.bill_of_lading) ?? billOfLading,
    carrierName: orNull(dto.shipping_line_name),
    containerNumbers: (dto.associated_container_numbers ?? []).map((n) => n.trim()).filter(Boolean),
    lastUpdated: orNull(dto.last_updated),
  };
}
