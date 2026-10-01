// ORDS DTO -> the shape the Shipments table renders. The one place that knows
// the procedure's snake_case keys, its string-or-number columns and its
// timestamp formats.
import { OWNER } from '../domain/constants';
import { shippingLineForCarrierName } from './jsoncargo.types';
import type { JsonCargoShippingLine } from './jsoncargo.types';
import type { OtmDoorToDoorShipmentDto, OtmTrackingJobDto } from './otm-shipments.types';

export interface Measure {
  value: number;
  unit: string | null;
}

export interface OtmShipment {
  shipmentNbr: string;
  shipmentType: string | null;
  buType: string | null;
  obType: string | null;
  bookingNbr: string | null;
  customerName: string | null;
  serviceProvider: string | null;
  /** Compact and upper-cased (`MSCU3486464`) — the form the tracking API takes. */
  containerNbr: string | null;
  containerType: string | null;
  sealNbr: string | null;
  linerName: string | null;
  voyageNbr: string | null;
  sourceLocation: string | null;
  destLocation: string | null;
  numStops: number | null;
  /** Epoch ms, or null when absent or unparseable. */
  startTime: number | null;
  endTime: number | null;
  weight: Measure | null;
  volume: Measure | null;
  packageCount: number | null;
  packagedItem: string | null;
  tripStatus: string | null;
  loadStatus: string | null;
  truckNbr: string | null;
  driverName: string | null;
  latestEvent: { type: string; at: number | null } | null;
  updatedAt: number | null;
  /** Best-effort carrier for the live tracking lookup; see `guessShippingLine`. */
  shippingLine: JsonCargoShippingLine | null;
}

function text(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function num(value: number | string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function measure(value: number | string | undefined, unit: string | undefined): Measure | null {
  const n = num(value);
  return n === null ? null : { value: n, unit: text(unit) };
}

const OTM_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/i;

/** Parses the formats OTM data arrives in: apex_json's ISO output
 * (`2026-09-30T12:03:37.000Z`), the table's own export form
 * (`2026-09-30 12:03:37.000 +0000`), and the zone-less text tracking events
 * store (`2026-09-30 12:03:37`). A missing zone is read as UTC, which is what
 * OTM stores and what this app's date formatters display. */
export function parseOtmTimestamp(raw: string | undefined): number | null {
  const match = raw ? OTM_TIMESTAMP.exec(raw.trim()) : null;
  if (!match) return null;
  const [, date, time, zone] = match;
  const offset = !zone || zone.toUpperCase() === 'Z' ? 'Z' : zone.replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2');
  const ms = Date.parse(`${date}T${time}${offset}`);
  return Number.isNaN(ms) ? null : ms;
}

// Customer names that plainly name a JSONCargo-supported line. Word-bounded,
// and ONE is only matched by its full name — "ONE" alone appears in far too
// many company names to be evidence of anything.
const CUSTOMER_LINE_PATTERNS: Array<[RegExp, JsonCargoShippingLine]> = [
  [/\bMAERSK\b/, 'MAERSK'],
  [/\bMSC\b|\bMEDITERRANEAN SHIPPING\b/, 'MSC'],
  [/\bHAPAG\b/, 'HAPAG_LLOYD'],
  [/\bHMM\b|\bHYUNDAI MERCHANT\b/, 'HMM'],
  [/\bOCEAN NETWORK EXPRESS\b/, 'ONE'],
  [/\bEVERGREEN\b/, 'EVERGREEN'],
  [/\bCMA\s*CGM\b/, 'CMA_CGM'],
  [/\bCOSCO\b/, 'COSCO'],
  [/\bZIM\b/, 'ZIM'],
  [/\bYANG\s*MING\b/, 'YANG_MING'],
  [/\bPIL\b|\bPACIFIC INTERNATIONAL LINES\b/, 'PIL'],
];

/** OTM records no carrier for a door-to-door move, so the live lookup's
 * shipping line is inferred. When the shipment has a customer, the customer's
 * name is the ONLY source (`MSC`, `MAERSK A/S`): the box's ISO 6346 owner
 * prefix names who registered it, not who is moving it, and leased boxes make
 * it disagree with the customer. A customer that isn't a JSONCargo-supported
 * line therefore gives no guess. Only a shipment with no customer at all
 * falls back to the owner prefix (the same guess the Track search makes).
 * Either can still be wrong — the live tracking screen marks it as guessed and
 * lets the user switch carrier. */
export function guessShippingLine(containerNbr: string | null, customerName: string | null): JsonCargoShippingLine | null {
  const customer = customerName?.trim().toUpperCase();
  if (customer) {
    return CUSTOMER_LINE_PATTERNS.find(([pattern]) => pattern.test(customer))?.[1] ?? null;
  }
  const owner = containerNbr ? OWNER[containerNbr.slice(0, 4)] : undefined;
  return owner ? shippingLineForCarrierName(owner) : null;
}

export function toOtmShipment(dto: OtmDoorToDoorShipmentDto): OtmShipment {
  const containerNbr = text(dto.container_nbr)?.toUpperCase().replace(/[\s-]+/g, '') ?? null;
  const customerName = text(dto.customer_name);
  const eventType = text(dto.latest_event_type);
  return {
    shipmentNbr: text(dto.shipment_nbr) ?? '—',
    shipmentType: text(dto.shipment_type),
    buType: text(dto.bu_type),
    obType: text(dto.ob_type),
    bookingNbr: text(dto.booking_nbr),
    customerName,
    serviceProvider: text(dto.service_provider),
    containerNbr,
    containerType: text(dto.container_type),
    sealNbr: text(dto.seal_nbr),
    linerName: text(dto.liner_name),
    voyageNbr: text(dto.voyage_nbr),
    sourceLocation: text(dto.source_location),
    destLocation: text(dto.dest_location),
    numStops: num(dto.num_stops),
    startTime: parseOtmTimestamp(dto.start_time),
    endTime: parseOtmTimestamp(dto.end_time),
    weight: measure(dto.total_weight, dto.total_weight_uom),
    volume: measure(dto.total_volume, dto.total_volume_uom),
    packageCount: num(dto.package_count),
    packagedItem: text(dto.packaged_item),
    tripStatus: text(dto.trip_status),
    loadStatus: text(dto.load_status),
    truckNbr: text(dto.truck_nbr),
    driverName: text(dto.driver_name),
    latestEvent: eventType ? { type: eventType, at: parseOtmTimestamp(dto.latest_event_date) } : null,
    updatedAt: parseOtmTimestamp(dto.update_date),
    shippingLine: guessShippingLine(containerNbr, customerName),
  };
}

/** The hourly OTM tracking job behind a Track press. */
export interface TrackingJob {
  jobName: string | null;
  shipmentNbr: string;
  shippingLine: string | null;
  /** True when the shipment already had a job running with this carrier. */
  alreadyRunning: boolean;
  /** True when a running job had a different carrier and was restarted with this one. */
  carrierChanged: boolean;
  runsTotal: number;
  runsDone: number;
  nextRunAt: number | null;
  endsAt: number | null;
}

export function toTrackingJob(dto: OtmTrackingJobDto, fallbackShipmentNbr: string): TrackingJob {
  return {
    jobName: text(dto.job_name),
    shipmentNbr: text(dto.shipment_nbr) ?? fallbackShipmentNbr,
    shippingLine: text(dto.shipping_line),
    alreadyRunning: dto.already_running === true,
    carrierChanged: dto.carrier_changed === true,
    runsTotal: num(dto.runs_total) ?? 24,
    runsDone: num(dto.runs_done) ?? 0,
    nextRunAt: parseOtmTimestamp(dto.next_run),
    endsAt: parseOtmTimestamp(dto.ends_at),
  };
}
