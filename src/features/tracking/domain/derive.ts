// Pure derivations over a ContainerRecord — timeline generation, status/ETA/
// last-free-day, and the status-pill style — ported from Tideline.dc.html.
import type { CSSProperties } from 'react';
import { DAY, IDX, MS, NOW, OFF, STATUS } from './constants';
import type { ContainerRecord, DashboardView, Severity, TimelineEntry } from './types';

export function timeline(c: ContainerRecord): TimelineEntry[] {
  const t0 = new Date(c.t0).getTime();
  const scale = c.dur / 25;
  const active = MS.filter((m) => {
    if (!c.ts && m.leg === 'ts') return false;
    if (!c.icd && m.leg === 'inland' && m.key !== 'gate_out') return false;
    return true;
  });
  const atIdx = IDX[c.at];
  return active.map((m) => {
    const i = IDX[m.key]!;
    const base = i <= IDX.pod_arrive! ? OFF[i]! * scale : c.dur + (OFF[i]! - OFF[IDX.pod_arrive!]!);
    const done = i <= atIdx!;
    return { m, i, done, t: t0 + (base + (done ? 0 : c.slip)) * DAY };
  });
}

export function statusOf(c: ContainerRecord): string {
  const a = IDX[c.at];
  if (a <= IDX.booked) return 'Booked';
  if (a < IDX.departed) return 'At origin';
  if (a === IDX.departed) return 'On water';
  if (a === IDX.ts_depart) return 'On water';
  if (a < IDX.pod_arrive) return c.ts ? 'Transshipment' : 'On water';
  if (a === IDX.pod_arrive) return 'At port';
  if (a <= IDX.available) return 'At port';
  if (a < IDX.gate_out) return 'On rail';
  if (a === IDX.gate_out) return 'Delivered';
  return 'Complete';
}

export function worst(c: ContainerRecord): Severity | null {
  if (c.flags.some((f) => f.sev === 'critical')) return 'critical';
  if (c.flags.some((f) => f.sev === 'warn')) return 'warn';
  if (c.flags.length) return 'info';
  return null;
}

export function etaOf(c: ContainerRecord): number {
  const tl = timeline(c);
  const pod = tl.find((e) => e.m.key === 'pod_arrive');
  return pod ? pod.t : tl[tl.length - 1]!.t;
}

export function lfdOf(c: ContainerRecord): number | null {
  if (!c.lfdOff) return null;
  return new Date(c.t0).getTime() + c.lfdOff * DAY;
}

export function pillStyle(status: string, big?: boolean): CSSProperties {
  const s = STATUS[status] || STATUS.Booked!;
  return {
    display: 'inline-flex',
    alignItems: 'center',
    height: big ? '26px' : '20px',
    padding: big ? '0 11px' : '0 8px',
    borderRadius: '5px',
    background: s.bg,
    color: s.fg,
    border: `1px solid ${s.bd}`,
    font: `${big ? '600 12px' : '600 10.5px'} 'Instrument Sans'`,
    letterSpacing: '.01em',
    whiteSpace: 'nowrap',
  };
}

/** The 3-4 letter code shown in the small carrier badge — MSC's "MAEU" prefix
 * is aliased to "MSK" for display, matching the source prototype. */
export function carrierBadgeLabel(c: ContainerRecord): string {
  if (c.cc === 'MAEU') return 'MSK';
  if (c.cc === 'HLC') return 'HLC';
  return c.cc.slice(0, 4);
}

export function laneShort(c: ContainerRecord): string {
  return `${c.pol.code} → ${(c.icd || c.pod).code}`;
}

export const VIEWS: DashboardView[] = [
  { k: 'all', label: 'All tracked', f: () => true },
  { k: 'attention', label: 'Needs attention', f: (c) => !!worst(c) },
  { k: 'water', label: 'In transit', f: (c) => ['On water', 'Transshipment'].includes(statusOf(c)) },
  {
    k: 'arriving',
    label: 'Arriving ≤7 days',
    f: (c) => {
      const e = etaOf(c) - NOW.getTime();
      return e > 0 && e < 7 * DAY;
    },
  },
  { k: 'available', label: 'Ready for pickup', f: (c) => IDX[c.at]! >= IDX.available! && IDX[c.at]! < IDX.gate_out! },
  { k: 'empty', label: 'Empty return due', f: (c) => IDX[c.at]! >= IDX.gate_out! && IDX[c.at]! < IDX.empty_in! },
  { k: 'done', label: 'Completed', f: (c) => IDX[c.at]! >= IDX.empty_in! },
];
