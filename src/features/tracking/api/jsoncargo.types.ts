// DTO shape for JSONCargo's container tracking endpoint
// (GET /api/v1/containers/{tracking_number}), per
// https://jsoncargo.com/documentation-api/. Every field is optional: the docs
// aren't exhaustive about which fields are present for which container
// states, so nothing here is trusted to exist without a null check.
export interface JsonCargoContainerDto {
  container_id?: string;
  container_type?: string;
  container_status?: string;
  shipping_line_name?: string;
  shipping_line_id?: string;
  tare?: number;
  shipped_from?: string;
  shipped_from_terminal?: string;
  shipped_to?: string;
  shipped_to_terminal?: string;
  atd_origin?: string;
  eta_final_destination?: string;
  last_location?: string;
  last_location_terminal?: string;
  next_location?: string;
  next_location_terminal?: string;
  atd_last_location?: string;
  eta_next_destination?: string;
  timestamp_of_last_location?: string;
  last_movement_timestamp?: string;
  loading_port?: string;
  discharging_port?: string;
  customs_clearance?: string;
  bill_of_lading?: string;
  last_vessel_name?: string;
  last_voyage_number?: string;
  current_vessel_name?: string;
  current_voyage_number?: string;
  last_updated?: string;
}

/** The exact `shipping_line` enum JSONCargo's API accepts — a fixed list of
 * 11 carriers, not an open string. Two carriers in this app's sample data
 * (OOCL, Hamburg Süd) are NOT in this list and have no live-tracking path. */
export const JSONCARGO_SHIPPING_LINES = [
  'MAERSK', 'HAPAG_LLOYD', 'HMM', 'ONE', 'EVERGREEN',
  'MSC', 'CMA_CGM', 'COSCO', 'ZIM', 'YANG_MING', 'PIL',
] as const;

export type JsonCargoShippingLine = (typeof JSONCARGO_SHIPPING_LINES)[number];

export function shippingLineLabel(line: JsonCargoShippingLine): string {
  return line.replace(/_/g, ' ');
}

/** Maps this app's existing carrier display names (see domain/constants.ts's
 * `CARRIERS` map and `OWNER` prefix table) to JSONCargo's shipping_line enum.
 * A name absent here has no live-tracking path — checked via
 * `shippingLineForCarrierName`, never assumed. */
const CARRIER_NAME_TO_SHIPPING_LINE: Record<string, JsonCargoShippingLine> = {
  MSC: 'MSC',
  Maersk: 'MAERSK',
  'Hapag-Lloyd': 'HAPAG_LLOYD',
  HMM: 'HMM',
  ONE: 'ONE',
  'CMA CGM': 'CMA_CGM',
  Evergreen: 'EVERGREEN',
  COSCO: 'COSCO',
  ZIM: 'ZIM',
  'Yang Ming': 'YANG_MING',
  PIL: 'PIL',
  // OOCL and Hamburg Süd are deliberately absent — JSONCargo does not
  // support them (verified against the documented shipping_line list).
};

export function shippingLineForCarrierName(carrierName: string): JsonCargoShippingLine | null {
  return CARRIER_NAME_TO_SHIPPING_LINE[carrierName] ?? null;
}

// DTOs for the Vessel Finder and Basic Vessel Tracking endpoints, per
// https://jsoncargo.com/documentation-api/ — used to resolve a container's
// vessel NAME (the only vessel identifier the container endpoint returns) to
// an IMO, then to a live lat/lon. Every field optional for the same reason as
// JsonCargoContainerDto: the docs are not a validated schema.
export interface JsonCargoVesselFinderDto {
  uuid?: string;
  name?: string;
  name_ais?: string;
  mmsi?: string;
  imo?: string;
}

export interface JsonCargoVesselBasicDto {
  uuid?: string;
  name?: string;
  mmsi?: string;
  imo?: string;
  lat?: number;
  lon?: number;
  speed?: number;
  course?: number;
  heading?: number;
  navigation_status?: string;
  destination?: string;
  last_position_UTC?: string;
  eta_UTC?: string;
}

// DTO for the Port Finder endpoint (GET /api/v1/port/find), per
// https://jsoncargo.com/documentation-api/ — used to label real nearby
// maritime places around a resolved vessel position. `radius` has an
// undocumented server-side max of 50 (confirmed empirically: 55 already
// errors) — anything above that fails the whole request rather than just
// capping it, so PORT_FINDER_MAX_RADIUS_KM exists to never send more.
export const PORT_FINDER_MAX_RADIUS_KM = 50;

export interface JsonCargoPortDto {
  uuid?: string;
  port_name?: string;
  country?: string;
  country_iso?: string;
  unlocode?: string;
  port_type?: string;
  area_lvl1?: string;
  area_lvl2?: string;
  lat?: number;
  lon?: number;
}

/** DTO for GET /api/v1/containers/bol/{bill_of_lading}/ — like the container
 * endpoint, confirmed live to require the same trailing slash and
 * `shipping_line` param, and to 404 with the same `{"error":{"title":...,
 * "details":...}}` shape for an unknown B/L (see `asJsonCargoApiError` in
 * jsoncargo.api.ts). No real bill of lading with associated containers was
 * available to verify the SUCCESS shape against the live API — the fields
 * below follow JSONCargo's own documented field list; only
 * `associated_container_numbers` is actually depended on. */
export interface JsonCargoBolDto {
  bill_of_lading?: string;
  shipping_line_name?: string;
  shipping_line_id?: string;
  associated_containers?: number;
  associated_container_numbers?: string[];
  last_updated?: string;
}
