// Domain types for the Tideline container-tracking sample dataset, ported
// from the Claude Design prototype (Tideline.dc.html)'s embedded logic.

export type LegKey = 'origin' | 'ocean1' | 'ts' | 'ocean2' | 'pod' | 'inland' | 'empty';
export type TransportMode = 'port' | 'ship' | 'rail' | 'truck';
export type SourceName = 'Carrier' | 'Terminal' | 'AIS' | 'Rail' | 'Depot' | 'Broker';
export type Severity = 'critical' | 'warn' | 'info';
export type ContainerType = 'Dry' | 'Reefer';

export interface PortRef {
  code: string;
  name: string;
  country: string;
  role: string;
}

export interface Milestone {
  key: string;
  leg: LegKey;
  plain: string;
  tech: string;
  src: SourceName;
}

export interface ContainerFlag {
  key: string;
  sev: Severity;
  chip: string;
  label: string;
  detail: string;
  act: string;
}

export interface ReconEntry {
  src: SourceName;
  when: string;
  tag: string;
}

export interface LegNote {
  off: number;
  plain: string;
  tech: string;
  src: SourceName;
  where: string;
}

export interface VesselPosition {
  lat: string;
  lon: string;
  speed: string;
  course: string;
  togo: string;
  pct: number;
}

export interface ContainerRecord {
  id: string;
  no: string;
  cc: string;
  iso: string;
  ctype: ContainerType;
  /** ISO departure timestamp the sample timeline is generated from. */
  t0: string;
  /** Planned transit duration in days, origin gate-in to POD arrival. */
  dur: number;
  /** Key of the furthest-reached milestone. */
  at: string;
  /** Days of schedule slip applied to not-yet-reached milestones. */
  slip: number;
  pol: PortRef;
  ts: PortRef | null;
  pod: PortRef;
  icd: PortRef | null;
  vessel: string;
  voy: string;
  imo: string;
  vessel1?: string;
  voy1?: string;
  bl: string;
  bkg: string;
  ref: string;
  shipper: string;
  consignee: string;
  cargo: string;
  freeDays: number;
  /** Days from t0 to last-free-day, when tracked separately from the timeline. */
  lfdOff?: number;
  chart?: boolean;
  pos?: VesselPosition;
  recon?: Record<string, ReconEntry[]>;
  notes?: Partial<Record<LegKey, LegNote[]>>;
  flags: ContainerFlag[];
}

export interface TimelineEntry {
  m: Milestone;
  i: number;
  done: boolean;
  t: number;
}

export interface TrackingRequest {
  id: string;
  no: string;
  // 'live' = no sample-data match, but the carrier prefix resolves to a
  // JSONCargo-supported shipping line — resolved via a real API call
  // (features/tracking/api/jsoncargo.queries.ts), not the simulated delay
  // the other three states use.
  state: 'search' | 'ok' | 'fail' | 'live';
  cid: string | null;
  carrier?: string | null;
  // Set only when the user explicitly picked a carrier before searching
  // (see TrackPage's carrier selector) — a plain string, not the
  // `JsonCargoShippingLine` union, so this domain type doesn't import from
  // the api/ layer. When present, this is used verbatim for the live lookup
  // instead of guessing one from the container's owner prefix, which is
  // what actually makes the result exact rather than a guess.
  shippingLine?: string;
  kind?: string;
  boxes?: number;
  when: string;
}

export interface DashboardView {
  k: string;
  label: string;
  f: (c: ContainerRecord) => boolean;
}
