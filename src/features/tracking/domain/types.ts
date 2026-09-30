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

/** The last live status seen for a tracked container — kept so the Track
 * page's cards can show something without spending a JSONCargo call on every
 * visit. Plain strings as JSONCargo reported them. */
export interface TrackedSnapshot {
  status: string | null;
  eta: string | null;
  vessel: string | null;
  lastLocation: string | null;
  nextLocation: string | null;
  lastUpdated: string | null;
  /** Epoch ms this snapshot was fetched. */
  capturedAt: number;
}

/** One container on the Track page's "Recently tracked" list, saved in this
 * browser. One entry per container number: tracking it again moves it to the
 * top rather than adding a duplicate. */
export interface TrackedContainer {
  /** The compact container number (`MSCU3486464`) — also the entry's id. */
  no: string;
  // A plain string, not the `JsonCargoShippingLine` union, so this domain type
  // doesn't import from the api/ layer. null = no carrier known yet; the card
  // asks for one.
  shippingLine: string | null;
  /** 'picked' = the user chose it; 'guessed' = from the owner prefix or a
   * shipment's customer. Only changes the carrier dropdown's label. */
  lineSource: 'picked' | 'guessed';
  /** Epoch ms of the most recent track. */
  trackedAt: number;
  /** Set when tracked from the Shipments table. */
  shipment?: {
    shipmentNbr: string;
    customerName: string | null;
    route: string | null;
  };
  snapshot?: TrackedSnapshot;
}

export interface DashboardView {
  k: string;
  label: string;
  f: (c: ContainerRecord) => boolean;
}
