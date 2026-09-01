// The "Tracking history" dashboard — ported from the `isDash` block in
// Tideline.dc.html, including its `rowFor`/stat-card view-model logic.
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { clickableRow } from '@/shared/ui/clickableRow';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS, DAY, IDX, NOW, SEV, SPINE } from '../domain/constants';
import { carrierBadgeLabel, etaOf, lfdOf, pillStyle, statusOf, timeline, worst, VIEWS } from '../domain/derive';
import { fmtD, fmtT, rel } from '../domain/format';
import type { ContainerRecord } from '../domain/types';

interface RowModel {
  c: ContainerRecord;
  status: string;
  spec: string;
  tracked: string;
  trackedRel: string;
  cc: string;
  ccBg: string;
  ccFg: string;
  voyLabel: string;
  polCode: string;
  polName: string;
  podCode: string;
  podName: string;
  eta: string;
  etaDelta: string;
  etaDeltaColor: string;
  lfd: string;
  lfdSub: string;
  lfdColor: string;
  spine: Array<{ name: string; bg: string }>;
  chips: Array<{ label: string; detail: string; sev: 'critical' | 'warn' | 'info' }>;
  updated: string;
  edgeColor: string;
}

function buildRow(c: ContainerRecord): RowModel {
  const tl = timeline(c);
  const status = statusOf(c);
  const atIdx = IDX[c.at]!;
  const sev = worst(c);
  const eta = etaOf(c);
  const lfd = lfdOf(c);
  const carrier = CARRIERS[c.cc]!;
  const etaDays = Math.round((eta - NOW.getTime()) / DAY);
  const lfdDays = lfd ? Math.floor((lfd - NOW.getTime()) / DAY) : null;
  const arrived = atIdx >= IDX.pod_arrive!;
  const dest = c.icd || c.pod;
  const lastDone = tl.filter((e) => e.done).slice(-1)[0];

  return {
    c,
    status,
    spec: `${c.iso} · ${c.ctype}`,
    tracked: fmtD(new Date(c.t0).getTime()),
    trackedRel: rel(new Date(c.t0).getTime()),
    cc: carrierBadgeLabel(c),
    ccBg: carrier.bg,
    ccFg: carrier.fg,
    voyLabel: `Voy ${c.voy} · IMO ${c.imo}`,
    polCode: c.pol.code,
    polName: c.pol.name,
    podCode: dest.code,
    podName: dest.name,
    eta: arrived && atIdx > IDX.pod_arrive! ? fmtD(eta) : `${fmtD(eta)} ${fmtT(eta)}`,
    etaDelta: c.slip > 0 ? `+${c.slip}d vs original` : arrived ? 'arrived' : etaDays >= 0 ? `in ${etaDays} days` : '',
    etaDeltaColor: c.slip > 0 ? '#DC2626' : '#64748B',
    lfd: lfd ? fmtD(lfd) : '—',
    lfdSub: lfd
      ? lfdDays! < 0
        ? `${Math.abs(lfdDays!)}d overdue`
        : lfdDays === 0
          ? 'today'
          : `in ${lfdDays}d`
      : arrived
        ? 'not set'
        : 'after discharge',
    lfdColor: lfd && lfdDays !== null && lfdDays <= 1 ? '#DC2626' : '#64748B',
    spine: SPINE.map((s) => {
      const target = IDX[s.upto]!;
      const bg = atIdx >= target ? '#587B7F' : atIdx >= target - 2 ? '#E1EAEA' : '#E1EAEA';
      return { name: s.name, bg: sev === 'critical' && atIdx < target && atIdx >= target - 2 ? '#E1EAEA' : bg };
    }),
    chips: c.flags.map((f) => ({ label: f.chip, detail: `${f.label} — ${f.detail}`, sev: f.sev })),
    updated: lastDone ? rel(lastDone.t) : '',
    edgeColor: sev ? SEV[sev].dot : 'transparent',
  };
}

const GRID_COLUMNS = '26px 84px 188px 158px 176px 172px 106px 100px 116px 1fr';

const COLS = [
  { label: 'Tracked', align: 'left' as const },
  { label: 'Container', align: 'left' as const },
  { label: 'Status / lifecycle', align: 'left' as const },
  { label: 'Vessel', align: 'left' as const },
  { label: 'Origin → Destination', align: 'left' as const },
  { label: 'ETA', align: 'left' as const },
  { label: 'Last free day', align: 'left' as const },
  { label: 'Flags', align: 'left' as const },
  { label: 'Updated', align: 'right' as const },
];

export function HistoryPage(): React.ReactElement {
  const navigate = useNavigate();
  const [view, setView] = useState('all');

  const cnt = (k: string): number => CONTAINERS.filter(VIEWS.find((v) => v.k === k)!.f).length;
  const onWater = cnt('water');
  const atPort = CONTAINERS.filter((c) => statusOf(c) === 'At port').length;
  const attention = cnt('attention');
  const crit = CONTAINERS.filter((c) => worst(c) === 'critical').length;

  const statDefs: Array<{ label: string; value: string | number; unit: string; sub: string; dot: string; k: string; hot?: boolean }> = [
    { label: 'Tracked by you', value: CONTAINERS.length, unit: 'boxes', sub: 'across 8 carriers', dot: '#1E293B', k: 'all' },
    { label: 'In transit', value: onWater, unit: 'boxes', sub: 'avg 6.1 days to arrival', dot: '#587B7F', k: 'water' },
    { label: 'At port', value: atPort, unit: 'boxes', sub: 'awaiting clearance or pickup', dot: '#2A5E90', k: 'available' },
    { label: 'Needs attention', value: attention, unit: 'boxes', sub: `${crit} critical · ${attention - crit} watch`, dot: '#EF4444', k: 'attention', hot: true },
    {
      label: 'LFD ≤ 2 days',
      value: CONTAINERS.filter((c) => {
        const l = lfdOf(c);
        return l && (l - NOW.getTime()) / DAY < 2;
      }).length,
      unit: 'boxes', sub: 'free time about to expire', dot: '#C4851A', k: 'attention',
    },
    { label: 'D&D exposure', value: '₹41.2K', unit: '', sub: 'accrued this month', dot: '#B45309', k: 'attention' },
  ];

  const activeView = VIEWS.find((v) => v.k === view) || VIEWS[0]!;
  const rows = CONTAINERS.filter(activeView.f)
    .slice()
    .sort((a, b) => new Date(b.t0).getTime() - new Date(a.t0).getTime())
    .map(buildRow);

  const rowStyle: CSSProperties = {
    display: 'grid', gridTemplateColumns: GRID_COLUMNS, alignItems: 'center', padding: '0 14px',
    minHeight: '58px', borderBottom: '1px solid #E1EAEA', cursor: 'pointer', position: 'relative',
  };

  return (
    <div style={{ padding: '26px 24px 60px', maxWidth: '1560px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '18px', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: '0 0 5px', font: "700 25px/1.1 'Instrument Sans'", letterSpacing: '-.028em' }}>Tracking history</h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748B' }}>
            Every container you have looked up, newest first · {attention} need attention · sources refreshed 2 minutes ago
          </p>
        </div>
        <div style={{ flex: 1 }} />
        <button style={{ height: '33px', padding: '0 13px', borderRadius: '8px', border: '1px solid #C3D5D6', background: '#fff', font: "500 12.5px 'Instrument Sans'", display: 'flex', alignItems: 'center', gap: '7px' }}>
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#64748B" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3v10m0 0 3.5-3.5M10 13 6.5 9.5M4 16h12" />
          </svg>
          Export CSV
        </button>
        <button
          onClick={() => {
            navigate(AppRoutes.share);
          }}
          style={{ height: '33px', padding: '0 13px', borderRadius: '8px', border: '1px solid #C3D5D6', background: '#fff', font: "500 12.5px 'Instrument Sans'", display: 'flex', alignItems: 'center', gap: '7px' }}
        >
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#64748B" strokeWidth={1.6} strokeLinecap="round">
            <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.4-2.4a3 3 0 0 0-4.2-4.2l-.7.7" />
            <path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.4 2.4a3 3 0 0 0 4.2 4.2l.7-.7" />
          </svg>
          Share view
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: '11px', marginBottom: '22px' }}>
        {statDefs.map((s) => (
          <div
            key={s.label}
            {...clickableRow(() => {
              if (s.k === 'attention') navigate(AppRoutes.exceptions);
              else setView(s.k);
            })}
            style={{
              background: s.hot ? '#1E293B' : '#fff', border: `1px solid ${s.hot ? '#1E293B' : '#C3D5D6'}`,
              borderRadius: '11px', padding: '14px 15px 13px', cursor: 'pointer', boxShadow: '0 1px 2px rgba(13,20,26,.04)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '9px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '2px', background: s.dot }} />
              <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.09em', textTransform: 'uppercase', color: s.hot ? '#94A3B8' : '#64748B', whiteSpace: 'nowrap' }}>{s.label}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '5px' }}>
              <span style={{ font: "600 26px/1 'Instrument Sans'", letterSpacing: '-.035em', color: s.hot ? '#fff' : '#1E293B' }}>{s.value}</span>
              <span style={{ fontSize: '11px', color: s.hot ? '#94A3B8' : '#64748B' }}>{s.unit}</span>
            </div>
            <div style={{ marginTop: '7px', fontSize: '11px', color: s.hot ? '#99C3C3' : '#64748B' }}>{s.sub}</div>
          </div>
        ))}
      </div>

      <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
        <div style={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid #E1EAEA', padding: '0 6px', overflowX: 'auto' }}>
          {VIEWS.map((v) => {
            const on = v.k === view;
            const n = cnt(v.k);
            return (
              <button
                key={v.k}
                onClick={() => {
                  setView(v.k);
                }}
                style={{
                  height: '42px', padding: '0 13px', border: 0, background: 'transparent', display: 'flex', alignItems: 'center', gap: '7px',
                  font: `${on ? '600' : '500'} 12.5px 'Instrument Sans'`, color: on ? '#1E293B' : '#64748B',
                  boxShadow: on ? 'inset 0 -2px 0 #F2BD7A' : 'none', whiteSpace: 'nowrap', flex: 'none',
                }}
              >
                {v.label}
                <span style={{ font: "500 10px 'IBM Plex Mono',monospace", padding: '2px 5px', borderRadius: '4px', background: on ? '#E1EAEA' : '#F0F4F4', color: on ? '#64748B' : '#64748B' }}>{n}</span>
              </button>
            );
          })}
          <div style={{ flex: 1, minWidth: '12px' }} />
          <button style={{ alignSelf: 'center', height: '26px', padding: '0 10px', marginLeft: '8px', borderRadius: '6px', border: '1px dashed #99C3C3', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B', flex: 'none' }}>
            ＋ New view
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4' }}>
          {['Carrier', 'Origin', 'Destination', 'Status', 'ETA window'].map((label) => (
            <button key={label} style={{ height: '27px', padding: '0 10px', borderRadius: '6px', border: '1px solid #E1EAEA', background: '#fff', font: "500 11.5px 'Instrument Sans'", color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', flex: 'none' }}>
              {label}
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="#C3D5D6" strokeWidth={1.6} strokeLinecap="round">
                <path d="M2 4l3 3 3-3" />
              </svg>
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>{rows.length} of {CONTAINERS.length} shown</span>
          <button style={{ height: '27px', width: '27px', borderRadius: '6px', border: '1px solid #E1EAEA', background: '#fff', display: 'grid', placeItems: 'center' }}>
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#64748B" strokeWidth={1.6} strokeLinecap="round">
              <path d="M4 6h12M4 10h12M4 14h8" />
            </svg>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: GRID_COLUMNS, alignItems: 'center', padding: '0 14px', height: '36px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4' }}>
          <span />
          {COLS.map((c) => (
            <span key={c.label} style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.1em', textTransform: 'uppercase', color: '#64748B', textAlign: c.align }}>
              {c.label}
            </span>
          ))}
        </div>

        {rows.map((r) => (
          <div
            key={r.c.id}
            {...clickableRow(() => {
              navigate(AppRoutes.trackingDetail(r.c.id));
            })}
            style={rowStyle}
          >
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '3px', background: r.edgeColor }} />
            <span style={{ width: '14px', height: '14px', borderRadius: '3px', border: '1.5px solid #99C3C3', background: '#fff' }} />
            <div style={{ paddingRight: '12px' }}>
              <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: '#64748B' }}>{r.tracked}</div>
              <div style={{ marginTop: '2px', fontSize: '10px', color: '#94A3B8' }}>{r.trackedRel}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', paddingRight: '12px' }}>
              <span style={{ width: '30px', height: '22px', flex: 'none', borderRadius: '4px', background: r.ccBg, color: r.ccFg, font: "600 9px/22px 'IBM Plex Mono',monospace", textAlign: 'center', letterSpacing: '.03em' }}>{r.cc}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.035em', color: '#1E293B' }}>{r.c.no}</div>
                <div style={{ marginTop: '3px', fontSize: '10.5px', color: '#64748B' }}>{r.spec}</div>
              </div>
            </div>
            <div style={{ paddingRight: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                <span style={pillStyle(r.status)}>{r.status}</span>
              </div>
              <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}>
                {r.spine.map((s) => (
                  <span key={s.name} title={s.name} style={{ height: '4px', flex: 1, borderRadius: '2px', background: s.bg }} />
                ))}
              </div>
            </div>
            <div>
              <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: '#64748B', letterSpacing: '.01em' }}>{r.c.vessel}</div>
              <div style={{ marginTop: '2px', fontSize: '10.5px', color: '#64748B' }}>{r.voyLabel}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <div>
                <div style={{ font: "600 11px 'IBM Plex Mono',monospace", letterSpacing: '.05em' }}>{r.polCode}</div>
                <div style={{ marginTop: '2px', fontSize: '10px', color: '#64748B' }}>{r.polName}</div>
              </div>
              <svg width="13" height="9" viewBox="0 0 14 9" fill="none" stroke="#C3D5D6" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 4.5h11M9 1.5l3 3-3 3" />
              </svg>
              <div>
                <div style={{ font: "600 11px 'IBM Plex Mono',monospace", letterSpacing: '.05em' }}>{r.podCode}</div>
                <div style={{ marginTop: '2px', fontSize: '10px', color: '#64748B' }}>{r.podName}</div>
              </div>
            </div>
            <div>
              <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace" }}>{r.eta}</div>
              <div style={{ marginTop: '2px', font: "500 10px 'IBM Plex Mono',monospace", color: r.etaDeltaColor }}>{r.etaDelta}</div>
            </div>
            <div>
              <div style={{ font: "600 11.5px 'IBM Plex Mono',monospace", color: r.lfdColor }}>{r.lfd}</div>
              <div style={{ marginTop: '2px', fontSize: '10px', color: '#64748B' }}>{r.lfdSub}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', paddingRight: '10px' }}>
              {r.chips.map((chip) => (
                <span
                  key={chip.label}
                  title={chip.detail}
                  style={{
                    display: 'inline-flex', alignItems: 'center', height: '19px', padding: '0 7px', borderRadius: '5px',
                    background: SEV[chip.sev].bg, color: SEV[chip.sev].fg, border: `1px solid ${SEV[chip.sev].bd}`,
                    font: "600 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.04em', whiteSpace: 'nowrap',
                  }}
                >
                  {chip.label}
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'flex-end' }}>
              <span style={{ fontSize: '11px', color: '#64748B' }}>{r.updated}</span>
              <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#C3D5D6" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 5l5 5-5 5" />
              </svg>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
