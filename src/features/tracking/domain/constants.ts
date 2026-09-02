// Reference tables ported verbatim from Tideline.dc.html's embedded logic.
import type { LegKey, Milestone, Severity, SourceName, TransportMode } from './types';

export const DAY = 86_400_000;
/** Fixed "now" the sample dataset's relative dates are computed against. */
export const NOW = new Date('2026-08-03T05:50:00Z');

export const MS: Milestone[] = [
  { key: 'booked', leg: 'origin', plain: 'Booking confirmed', tech: 'BOOKING CONFIRMED', src: 'Carrier' },
  { key: 'empty_out', leg: 'origin', plain: 'Empty container picked up', tech: 'EMPTY DISPATCH', src: 'Depot' },
  { key: 'gate_in', leg: 'origin', plain: 'Gated in at origin port', tech: 'FULL GATE-IN AT POL', src: 'Terminal' },
  { key: 'loaded', leg: 'origin', plain: 'Loaded on board', tech: 'LOADED ON VESSEL', src: 'Terminal' },
  { key: 'departed', leg: 'ocean1', plain: 'Sailed from origin', tech: 'VESSEL DEPARTURE POL', src: 'AIS' },
  { key: 'ts_arrive', leg: 'ts', plain: 'Arrived at transshipment hub', tech: 'VESSEL ARRIVAL T/S', src: 'AIS' },
  { key: 'ts_discharge', leg: 'ts', plain: 'Discharged for transshipment', tech: 'DISCHARGED AT T/S', src: 'Terminal' },
  { key: 'ts_load', leg: 'ts', plain: 'Loaded on connecting vessel', tech: 'LOADED ON VESSEL T/S', src: 'Terminal' },
  { key: 'ts_depart', leg: 'ts', plain: 'Sailed from transshipment hub', tech: 'VESSEL DEPARTURE T/S', src: 'AIS' },
  { key: 'pod_arrive', leg: 'ocean2', plain: 'Vessel arrives destination', tech: 'VESSEL ARRIVAL POD', src: 'Carrier' },
  { key: 'discharged', leg: 'pod', plain: 'Discharged at destination', tech: 'DISCHARGED AT POD', src: 'Terminal' },
  { key: 'customs', leg: 'pod', plain: 'Customs cleared', tech: 'CUSTOMS RELEASE / BOE', src: 'Broker' },
  { key: 'available', leg: 'pod', plain: 'Available for pickup', tech: 'AVAILABLE FOR DELIVERY', src: 'Terminal' },
  { key: 'rail_load', leg: 'inland', plain: 'Loaded on rail', tech: 'RAIL LOADED AT POD', src: 'Rail' },
  { key: 'rail_arrive', leg: 'inland', plain: 'Arrived at inland depot', tech: 'RAIL ARRIVAL ICD', src: 'Rail' },
  { key: 'gate_out', leg: 'inland', plain: 'Delivered to consignee', tech: 'GATE-OUT FULL', src: 'Depot' },
  { key: 'empty_in', leg: 'empty', plain: 'Empty returned to depot', tech: 'EMPTY RETURN', src: 'Depot' },
];

export const OFF = [0, 3, 5, 7, 7.4, 14, 14.6, 16, 16.7, 25, 25.5, 27, 27.3, 29, 32, 33, 36];

export const IDX: Record<string, number> = {};
MS.forEach((m, i) => {
  IDX[m.key] = i;
});

export const LEGS: Record<LegKey, { label: string; mode: TransportMode }> = {
  origin: { label: 'Origin', mode: 'port' },
  ocean1: { label: 'Ocean leg', mode: 'ship' },
  ts: { label: 'Transshipment', mode: 'port' },
  ocean2: { label: 'Ocean leg', mode: 'ship' },
  pod: { label: 'Destination port', mode: 'port' },
  inland: { label: 'Inland rail', mode: 'rail' },
  empty: { label: 'Empty return', mode: 'truck' },
};

export const MODE_ICON: Record<TransportMode, string> = {
  port: 'M3.5 16.5h13M6 16.5V6.5h9M6 6.5 9.5 4M12.5 6.5v3.5M11 10h3',
  ship: 'M3.5 11.5h13l-1.8 5H5.3zM10 11.5V4.5M10 5l4 2-4 1.8',
  rail: 'M6.5 3.5h7v8h-7zM7 11.5 5 16.5M13 11.5l2 5M8.5 16.5h3M8.5 6.5h3',
  truck: 'M2.5 6h8.5v7H2.5zM11 8.5h3.5L17 11.5V13h-6zM5.5 15.5a1.4 1.4 0 1 0 0-.01M13.5 15.5a1.4 1.4 0 1 0 0-.01',
};

// ISO 6346/BIC owner-code prefixes for guessing a carrier from a bare
// container number, cross-checked against a standard "Major Carrier Codes &
// Container Prefixes" industry reference table (common container prefixes
// only — the reference's separate SCAC/booking-code column, e.g. ONEY,
// CMDU, EGLV, is a DIFFERENT code space that never appears as a container
// number's owner prefix, so none of that column belongs here). That pass
// caught two wrong guesses from an earlier, unverified expansion — HMM's
// real prefix is HDMU, not HMMU; CMA CGM's is APLU, not APHU — and added
// MRSK, GESU, CHCU, CHLU, MOLU. FCIU, MSMU, CSNU, BMOU, HLBU, TCLU, EISU
// and OOCU predate that reference check and aren't in it either way; kept
// since nothing contradicts them, not because they're confirmed. PIL isn't
// in the reference table at all — PCIU is this app's own guess, still
// unverified. Ordered to match JSONCARGO_SHIPPING_LINES (jsoncargo.types.ts)
// so every carrier JSONCargo can actually query has at least one prefix
// here. OOCL and Hamburg Süd close out the table: sample-dataset-only
// carriers with no live-tracking path (see the comment on
// CARRIER_NAME_TO_SHIPPING_LINE in jsoncargo.types.ts).
export const OWNER: Record<string, string> = {
  MAEU: 'Maersk', MRKU: 'Maersk', MSKU: 'Maersk', MRSK: 'Maersk', FCIU: 'Maersk',
  HLXU: 'Hapag-Lloyd', HLCU: 'Hapag-Lloyd', HLBU: 'Hapag-Lloyd',
  HDMU: 'HMM',
  ONEU: 'ONE', TGHU: 'ONE', NYKU: 'ONE', MOLU: 'ONE', TCLU: 'ONE',
  EGHU: 'Evergreen', EMCU: 'Evergreen', EISU: 'Evergreen',
  MSCU: 'MSC', MEDU: 'MSC', GESU: 'MSC', MSMU: 'MSC',
  CMAU: 'CMA CGM', APLU: 'CMA CGM', CHCU: 'CMA CGM', BMOU: 'CMA CGM',
  COSU: 'COSCO', CBHU: 'COSCO', CHLU: 'COSCO', CSNU: 'COSCO',
  ZIMU: 'ZIM',
  YMLU: 'Yang Ming',
  PCIU: 'PIL',
  SUDU: 'Hamburg Süd',
  OOLU: 'OOCL', OOCU: 'OOCL',
};

export const CARRIERS: Record<string, { name: string; bg: string; fg: string }> = {
  MSC: { name: 'MSC', bg: '#0B2E6F', fg: '#fff' },
  MAEU: { name: 'Maersk', bg: '#0C4A8F', fg: '#fff' },
  HLC: { name: 'Hapag-Lloyd', bg: '#0A4F35', fg: '#fff' },
  ONE: { name: 'ONE', bg: '#A6186B', fg: '#fff' },
  CMA: { name: 'CMA CGM', bg: '#12315E', fg: '#fff' },
  EMC: { name: 'Evergreen', bg: '#0E5C3A', fg: '#fff' },
  OOCL: { name: 'OOCL', bg: '#1F3C6E', fg: '#fff' },
  COS: { name: 'COSCO', bg: '#8A1A22', fg: '#fff' },
  SUD: { name: 'Hamburg Süd', bg: '#8C1F2F', fg: '#fff' },
};

export const STATUS: Record<string, { bg: string; fg: string; bd: string }> = {
  Booked: { bg: '#EEE0C0', fg: '#6B5D3E', bd: '#DAC69A' },
  'At origin': { bg: '#EEF2F6', fg: '#3F5A73', bd: '#D7E1EB' },
  'On water': { bg: '#E6F1EE', fg: '#316F64', bd: '#C7DFDA' },
  Transshipment: { bg: '#E9F1F6', fg: '#215F82', bd: '#CBE2ED' },
  'At port': { bg: '#EAF0F7', fg: '#2A5E90', bd: '#CFDFEF' },
  'On rail': { bg: '#FBF3DE', fg: '#8A6410', bd: '#EEDFB4' },
  Delivered: { bg: '#EDF4EC', fg: '#3D6B41', bd: '#D5E5D3' },
  Complete: { bg: '#F2F1EC', fg: '#8C7F60', bd: '#DFCBA0' },
};

// Danger/warning/info map directly onto the Naqleen OTM color spec's Section
// 2.5 status system — unlike STATUS/SRC below (Tideline-specific categorical
// systems with no faithful Naqleen equivalent) or CARRIERS/OWNER (real
// external brand identity), severity is exactly the concept that spec
// defines, so it gets the literal Naqleen tokens rather than being excluded.
export const SEV: Record<Severity, { bg: string; fg: string; bd: string; dot: string }> = {
  critical: { bg: '#FBE1E5', fg: '#DC2626', bd: '#D1A3AB', dot: '#EF4444' },
  warn: { bg: '#FBF0D6', fg: '#B45309', bd: '#C7B481', dot: '#C4851A' },
  info: { bg: '#E0F2FE', fg: '#0EA5E9', bd: '#BAE6FD', dot: '#0EA5E9' },
};

export const SRC: Record<SourceName, { bg: string; fg: string }> = {
  Carrier: { bg: '#EEF2F6', fg: '#3F5A73' },
  Terminal: { bg: '#F1EEF7', fg: '#57468A' },
  AIS: { bg: '#E6F1EE', fg: '#316F64' },
  Rail: { bg: '#FBF3DE', fg: '#8A6410' },
  Depot: { bg: '#EEE0C0', fg: '#6B5D3E' },
  Broker: { bg: '#FDF0EA', fg: '#9A5220' },
};

export const SPINE: Array<{ name: string; upto: string }> = [
  { name: 'Origin', upto: 'loaded' },
  { name: 'Ocean', upto: 'departed' },
  { name: 'Transshipment', upto: 'ts_depart' },
  { name: 'Port', upto: 'available' },
  { name: 'Inland', upto: 'gate_out' },
  { name: 'Empty return', upto: 'empty_in' },
];

export const CRUMB: Record<string, string> = {
  add: 'Track',
  dashboard: 'Tracking history',
  detail: 'Container detail',
  exceptions: 'Exceptions',
  map: 'Live map',
  share: 'Shared link',
};
