// The container detail screen — ported from the `isDetail` block in
// Tideline.dc.html, including its `detailVals` view-model logic.
import { useState, type CSSProperties } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS, DAY, IDX, LEGS, MODE_ICON, NOW, SEV, SRC } from '../domain/constants';
import { carrierBadgeLabel, etaOf, lfdOf, pillStyle, statusOf, timeline } from '../domain/derive';
import { fmtD, fmtT, rel } from '../domain/format';
import type { ContainerRecord, LegKey, ReconEntry, TimelineEntry } from '../domain/types';
import { useIsSubscribed, useTrackingStore } from '../store/tracking-store';

const LEG_ORDER: LegKey[] = ['origin', 'ocean1', 'ts', 'ocean2', 'pod', 'inland', 'empty'];

interface EventModel {
  plain: string;
  src: string;
  where: string;
  date: string;
  time: string;
  timeFg: string;
  labelFg: string;
  chipBg: string;
  chipFg: string;
  nodeStyle: CSSProperties;
  railStyle: CSSProperties;
  recon: ReconEntry[];
  reconKey: string | null;
}

interface LegModel {
  key: LegKey;
  done: boolean;
  label: string;
  place: string;
  modeIcon: string;
  modeFg: string;
  modeChipStyle: CSSProperties;
  titleFg: string;
  span: string;
  live: boolean;
  events: EventModel[];
}

function buildLegs(c: ContainerRecord, tl: TimelineEntry[], msOnly: boolean, openEvents: Set<string>): LegModel[] {
  const atIdx = IDX[c.at]!;
  const legs: LegModel[] = [];
  const legOf = (m: TimelineEntry['m']): LegKey => (!c.ts && m.leg === 'ocean2' ? 'ocean1' : m.leg);

  LEG_ORDER.forEach((lk) => {
    const evs = tl.filter((e) => legOf(e.m) === lk);
    if (!evs.length) return;
    const notes = c.notes?.[lk] || [];
    const t0 = new Date(c.t0).getTime();
    let all: Array<{ t: number; done: boolean; note: boolean; m: { plain: string; tech: string; src: string; where?: string; key?: string; leg?: LegKey } }> = evs.map((e) => ({
      t: e.t, done: e.done, note: false, m: e.m,
    }));
    if (!msOnly) {
      notes.forEach((n) => {
        all.push({ t: t0 + n.off * DAY, done: true, note: true, m: { plain: n.plain, tech: n.tech, src: n.src, where: n.where } });
      });
    }
    all = all.sort((a, b) => a.t - b.t);

    const place = lk === 'origin' ? c.pol : lk === 'ts' ? c.ts : lk === 'pod' ? c.pod : lk === 'inland' || lk === 'empty' ? c.icd || c.pod : null;
    const from = lk === 'ocean1' ? c.pol : c.ts || c.pol;
    const to = lk === 'ocean1' ? c.ts || c.pod : c.pod;
    const legDone = all.every((e) => e.done);
    const isCurrent = !legDone && !all.some((e) => e.done) && legs.every((l) => l.done);
    const mode = LEGS[lk].mode;

    legs.push({
      key: lk,
      done: legDone,
      label: LEGS[lk].label,
      place: lk === 'ocean1' || lk === 'ocean2' ? `${from.code} → ${to.code}` : place ? `${place.name} · ${place.code}` : '',
      modeIcon: MODE_ICON[mode],
      modeFg: legDone ? '#15803D' : isCurrent ? '#F2BD7A' : '#64748B',
      modeChipStyle: {
        width: '24px', height: '24px', borderRadius: '7px', display: 'grid', placeItems: 'center',
        background: legDone ? '#DEF4E8' : isCurrent ? '#F0F4F4' : '#F5F7F7',
        border: `1px solid ${legDone ? '#95BEA7' : isCurrent ? '#E1EAEA' : '#C3D5D6'}`,
      },
      titleFg: legDone || isCurrent ? '#1E293B' : '#64748B',
      span: all.length ? (legDone ? `${fmtD(all[0]!.t)} – ${fmtD(all[all.length - 1]!.t)}` : `est ${fmtD(all[all.length - 1]!.t)}`) : '',
      live: (lk === 'ocean2' && !!c.pos && atIdx < IDX.pod_arrive!) || (lk === 'ocean1' && !!c.pos && !c.ts && atIdx < IDX.pod_arrive!),
      events: all.map((e) => {
        const key = e.m.key;
        const recon = key && c.recon?.[key];
        const reconKey = key ? `${c.id}:${key}` : null;
        const isOpen = reconKey ? openEvents.has(reconKey) : false;
        const where = e.note
          ? e.m.where!
          : e.m.leg === 'origin' || e.m.leg === 'ocean1'
            ? `${c.pol.name} · ${c.pol.code}`
            : e.m.leg === 'ts'
              ? `${c.ts!.name} · ${c.ts!.code}`
              : e.m.leg === 'ocean2' || e.m.leg === 'pod'
                ? `${c.pod.name} · ${c.pod.code}`
                : `${(c.icd || c.pod).name} · ${(c.icd || c.pod).code}`;
        const sc = SRC[e.m.src as keyof typeof SRC] || SRC.Carrier;
        const plainTxt = e.done ? e.m.plain : e.m.plain.replace('Vessel arrives', 'Vessel arrival');
        return {
          plain: plainTxt,
          src: e.m.src,
          where,
          date: (e.done ? '' : 'est ') + fmtD(e.t),
          time: e.done ? fmtT(e.t) : rel(e.t),
          timeFg: e.done ? '#64748B' : '#64748B',
          labelFg: e.done ? '#1E293B' : '#64748B',
          chipBg: e.done ? sc.bg : '#F0F4F4',
          chipFg: e.done ? sc.fg : '#64748B',
          nodeStyle: {
            position: 'relative', width: e.note ? '8px' : '13px', height: e.note ? '8px' : '13px',
            marginLeft: e.note ? '4px' : '1px', marginTop: e.note ? '4px' : '1px', borderRadius: '50%',
            background: e.done ? (e.note ? '#99C3C3' : '#587B7F') : '#fff',
            border: e.done ? '0' : '2px dashed #99C3C3', boxShadow: e.done && !e.note ? '0 0 0 3px #DEF4E8' : 'none', zIndex: 2,
          },
          railStyle: { position: 'absolute', left: '8px', top: 0, bottom: '-6px', width: e.done ? '2px' : '0', background: e.done ? '#C3D5D6' : 'transparent', borderLeft: e.done ? '0' : '2px dashed #E1EAEA' },
          recon: isOpen && recon ? recon : [],
          reconKey: recon ? reconKey : null,
        };
      }),
    });
  });
  return legs;
}

export function DetailPage(): React.ReactElement {
  const { id } = useParams();
  const navigate = useNavigate();
  const container = CONTAINERS.find((c) => c.id === id);
  const [msOnly, setMsOnly] = useState(false);
  const [openEvents, setOpenEvents] = useState<Set<string>>(new Set());
  const flash = useTrackingStore((s) => s.flash);
  const toggleSubscription = useTrackingStore((s) => s.toggleSubscription);
  const subscribed = useIsSubscribed(id ?? '');
  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '16px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B' },
    { background: '#C3D5D6', color: '#1E293B' },
  );
  const subBtn = useHoverStyle(
    { height: '33px', padding: '0 13px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '7px', font: "500 12.5px 'Instrument Sans'", border: `1px solid ${subscribed ? '#95BEA7' : '#C3D5D6'}`, background: subscribed ? '#DEF4E8' : '#fff', color: subscribed ? '#15803D' : '#64748B' },
    {},
  );

  if (!container) return <Navigate to={AppRoutes.history} replace />;

  const c = container;
  const tl = timeline(c);
  const atIdx = IDX[c.at]!;
  const carrier = CARRIERS[c.cc]!;
  const status = statusOf(c);
  const eta = etaOf(c);
  const lfd = lfdOf(c);
  const dest = c.icd || c.pod;

  const nodes = [c.pol, c.ts, c.pod, c.icd].filter((n): n is NonNullable<typeof n> => !!n);
  const nodeMs: Record<string, string> = { [c.pol.code]: 'departed' };
  if (c.ts) nodeMs[c.ts.code] = 'ts_depart';
  nodeMs[c.pod.code] = 'pod_arrive';
  if (c.icd) nodeMs[c.icd.code] = 'rail_arrive';
  const reached = nodes.map((n) => IDX[nodeMs[n.code]!]! <= atIdx);
  const seg = reached.filter(Boolean).length;
  const routePct = nodes.length > 1 ? Math.min(100, Math.max(0, ((seg - 1 + (seg < nodes.length ? 0.55 : 0)) / (nodes.length - 1)) * 100)) : 100;

  const legs = buildLegs(c, tl, msOnly, openEvents);

  const toggleRecon = (key: string): void => {
    setOpenEvents((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const lfdDays = lfd ? Math.floor((lfd - NOW.getTime()) / DAY) : null;
  const emptyEv = tl.find((e) => e.m.key === 'empty_in');
  const dates = [
    {
      label: `ETA ${c.pod.code}`, value: `${fmtD(eta)} · ${fmtT(eta)}`, fg: '#1E293B',
      sub: c.slip > 0 ? `revised +${c.slip} days · was ${fmtD(eta - c.slip * DAY)}` : atIdx >= IDX.pod_arrive! ? `arrived ${rel(eta)}` : rel(eta),
      subFg: c.slip > 0 ? '#DC2626' : '#64748B',
    },
    {
      label: 'Last free day', value: lfd ? fmtD(lfd) : 'not started', fg: lfd && lfdDays !== null && lfdDays <= 1 ? '#DC2626' : '#1E293B',
      sub: lfd ? (lfdDays! < 0 ? `${Math.abs(lfdDays!)} days overdue · demurrage running` : rel(lfd)) : `starts at discharge · ${c.freeDays} free days`,
      subFg: lfd && lfdDays !== null && lfdDays <= 1 ? '#DC2626' : '#64748B',
    },
    { label: 'Free time', value: `${c.freeDays} days`, fg: '#1E293B', sub: 'combined detention & demurrage', subFg: '#64748B' },
    { label: 'Empty return by', value: emptyEv ? fmtD(emptyEv.t) : '—', fg: '#1E293B', sub: emptyEv ? (emptyEv.done ? 'returned' : rel(emptyEv.t)) : '', subFg: '#64748B' },
  ];

  const hasHold = c.flags.some((f) => f.key === 'hold');
  const hasDem = c.flags.some((f) => f.key === 'dem');
  const holdRow = (label: string, ok: boolean, value: string): { label: string; value: string; ok: boolean } => ({ label, value, ok });
  const holds = [
    holdRow('Customs hold', !hasHold, hasHold ? 'EXAM' : 'CLEAR'),
    holdRow('Freight hold', true, 'PAID'),
    holdRow('Terminal hold', true, 'CLEAR'),
    holdRow('Demurrage accrued', !hasDem, hasDem ? '₹16,800' : '₹0'),
  ];

  const blOk = c.bl !== '—';
  const docs = [
    { label: 'Bill of Lading', state: blOk ? 'ON FILE' : 'PENDING', ok: blOk },
    { label: 'Commercial invoice', state: 'ON FILE', ok: true },
    { label: 'Packing list', state: 'ON FILE', ok: true },
    { label: 'Bill of Entry', state: atIdx >= IDX.customs! ? 'FILED' : 'PENDING', ok: atIdx >= IDX.customs! },
  ];

  const sources = [
    { name: 'Carrier', age: '12 min ago' },
    { name: 'Terminal', age: '34 min ago' },
    { name: 'AIS', age: '6 min ago' },
    { name: 'Rail', age: 'awaiting leg' },
  ] as const;

  const tabAllStyle: CSSProperties = { height: '26px', padding: '0 11px', border: 0, borderRadius: '5px', font: "500 11.5px 'Instrument Sans'", background: msOnly ? 'transparent' : '#fff', color: msOnly ? '#64748B' : '#1E293B', boxShadow: msOnly ? 'none' : '0 1px 2px rgba(13,20,26,.08)' };
  const tabMsStyle: CSSProperties = { height: '26px', padding: '0 11px', border: 0, borderRadius: '5px', font: "500 11.5px 'Instrument Sans'", background: msOnly ? '#fff' : 'transparent', color: msOnly ? '#1E293B' : '#64748B', boxShadow: msOnly ? '0 1px 2px rgba(13,20,26,.08)' : 'none' };

  const eventCount = tl.length;
  const progressDone = tl.filter((e) => e.done).length;

  return (
    <div style={{ padding: '20px 24px 70px', maxWidth: '1560px' }}>
      <button
        onClick={() => {
          navigate(AppRoutes.history);
        }}
        style={backBtn.style}
        onMouseEnter={backBtn.onMouseEnter}
        onMouseLeave={backBtn.onMouseLeave}
      >
        <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5l-5 5 5 5" />
        </svg>
        Tracking history
      </button>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '20px', marginBottom: '20px' }}>
        <div style={{ width: '52px', height: '52px', flex: 'none', borderRadius: '11px', background: carrier.bg, color: carrier.fg, display: 'grid', placeItems: 'center', font: "600 13px 'IBM Plex Mono',monospace", letterSpacing: '.04em' }}>
          {carrierBadgeLabel(c)}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '7px' }}>
            <h1 style={{ margin: 0, font: "600 27px/1 'IBM Plex Mono',monospace", letterSpacing: '.06em' }}>{c.no}</h1>
            <button
              title="Copy"
              onClick={() => {
                void navigator.clipboard.writeText(c.no.replace(/\s/g, ''));
                flash(`Copied ${c.no.replace(/\s/g, '')}`);
              }}
              style={{ width: '26px', height: '26px', borderRadius: '6px', border: '1px solid #C3D5D6', background: '#fff', display: 'grid', placeItems: 'center' }}
            >
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#64748B" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                <rect x={7} y={7} width={9} height={9} rx={2} />
                <path d="M13 5H6a2 2 0 0 0-2 2v7" />
              </svg>
            </button>
            <span style={pillStyle(status, true)}>{status}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px', fontSize: '12.5px', color: '#64748B', flexWrap: 'wrap' }}>
            <span>{carrier.name}</span>
            <span style={{ color: '#99C3C3' }}>·</span>
            <span>{`${c.iso} · ${c.ctype}`}</span>
            <span style={{ color: '#99C3C3' }}>·</span>
            <span>{c.cargo}</span>
            <span style={{ color: '#99C3C3' }}>·</span>
            <span style={{ font: "500 11.5px 'IBM Plex Mono',monospace" }}>B/L {c.bl}</span>
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => {
              toggleSubscription(c.id);
            }}
            style={subBtn.style}
            onMouseEnter={subBtn.onMouseEnter}
            onMouseLeave={subBtn.onMouseLeave}
          >
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
              <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 3.5-1.5 5-1.5 5h12s-1.5-1.5-1.5-5A4.5 4.5 0 0 0 10 3ZM8.4 16a1.8 1.8 0 0 0 3.2 0" />
            </svg>
            {subscribed ? 'Alerts on' : 'Subscribe'}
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
            Share link
          </button>
          <button style={{ width: '33px', height: '33px', borderRadius: '8px', border: '1px solid #C3D5D6', background: '#fff', display: 'grid', placeItems: 'center' }}>
            <svg width="15" height="15" viewBox="0 0 20 20" fill="#64748B">
              <circle cx={5} cy={10} r={1.5} />
              <circle cx={10} cy={10} r={1.5} />
              <circle cx={15} cy={10} r={1.5} />
            </svg>
          </button>
        </div>
      </div>

      {c.flags.map((f) => {
        const s = SEV[f.sev];
        return (
          <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: '11px', padding: '11px 14px', marginBottom: '10px', background: s.bg, border: `1px solid ${s.bd}`, borderRadius: '10px' }}>
            <span style={{ width: '20px', height: '20px', flex: 'none', borderRadius: '50%', background: s.dot, display: 'grid', placeItems: 'center' }}>
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round">
                <path d="M10 4.5v7M10 15h.01" />
              </svg>
            </span>
            <span style={{ font: "600 12.5px 'Instrument Sans'", color: s.fg, flex: 'none' }}>{f.label}</span>
            <span style={{ fontSize: '12.5px', color: s.fg, minWidth: 0 }}>{f.detail}</span>
            <span style={{ flex: 1 }} />
            <button style={{ height: '27px', padding: '0 11px', borderRadius: '7px', border: `1px solid ${s.bd}`, background: '#fff', color: s.fg, font: "600 11.5px 'Instrument Sans'", flex: 'none', whiteSpace: 'nowrap' }}>
              {f.act}
            </button>
          </div>
        );
      })}

      <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '22px 26px 18px', marginBottom: '16px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', marginBottom: '26px' }}>
          <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B' }}>Route</span>
          <span style={{ fontSize: '12px', color: '#64748B' }}>{`${c.pol.name} → ${dest.name} · ${c.vessel} ${c.voy}${c.ts ? ` via ${c.ts.name}` : ' direct'}`}</span>
          <span style={{ flex: 1 }} />
          <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#15803D' }}>{progressDone} of {eventCount} milestones complete</span>
        </div>
        <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${nodes.length},1fr)`, alignItems: 'start' }}>
          <span style={{ position: 'absolute', left: '10px', right: `calc(${(100 / nodes.length).toFixed(3)}% - 10px)`, top: '9px', height: '2px', background: '#C3D5D6', borderRadius: '1px' }}>
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${routePct.toFixed(1)}%`, background: 'linear-gradient(90deg,#587B7F,#709FA2)', borderRadius: '1px' }} />
            <span style={{ position: 'absolute', top: '-8px', left: `${routePct.toFixed(1)}%`, transform: 'translateX(-50%)', width: '18px', height: '18px', borderRadius: '50%', background: '#F2BD7A', border: '3px solid #fff', boxShadow: '0 2px 8px rgba(242,189,122,.5)' }} />
          </span>
          {nodes.map((n, i) => {
            const on = reached[i];
            const est = tl.find((e) => e.m.key === nodeMs[n.code]);
            return (
              <div key={n.code} style={{ position: 'relative', paddingRight: '18px' }}>
                <div style={{ position: 'relative', width: '20px', height: '20px', borderRadius: '50%', zIndex: 2, background: on ? '#587B7F' : '#fff', border: on ? '4px solid #fff' : '2px solid #99C3C3', boxShadow: on ? '0 0 0 1px #587B7F' : 'none' }} />
                <div style={{ marginTop: '16px', font: "600 12px 'IBM Plex Mono',monospace", letterSpacing: '.05em', color: on ? '#1E293B' : '#64748B' }}>{n.code}</div>
                <div style={{ marginTop: '3px', font: "600 12.5px 'Instrument Sans'", color: on ? '#1E293B' : '#64748B' }}>{n.name}</div>
                <div style={{ marginTop: '2px', fontSize: '11px', color: '#64748B' }}>{n.role}</div>
                <div style={{ marginTop: '9px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ font: "600 11px 'IBM Plex Mono',monospace", padding: '3px 7px', borderRadius: '4px', whiteSpace: 'nowrap', background: on ? '#DEF4E8' : '#F5F7F7', color: on ? '#15803D' : '#64748B', letterSpacing: '.02em' }}>
                    {est ? (est.done ? fmtD(est.t) : `est ${fmtD(est.t)}`) : '—'}
                  </span>
                  <span style={{ fontSize: '10.5px', color: '#64748B', whiteSpace: 'nowrap' }}>{est ? (est.done ? 'actual' : rel(est.t)) : ''}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 344px', gap: '16px', alignItems: 'start' }}>
        <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px 22px', borderBottom: '1px solid #E1EAEA' }}>
            <h2 style={{ margin: 0, font: "600 15px 'Instrument Sans'", letterSpacing: '-.015em' }}>Container lifecycle</h2>
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#64748B', letterSpacing: '.05em' }}>{eventCount} milestones</span>
            <span style={{ flex: 1 }} />
            <div style={{ display: 'flex', background: '#E1EAEA', borderRadius: '7px', padding: '2px' }}>
              <button
                onClick={() => {
                  setMsOnly(false);
                }}
                style={tabAllStyle}
              >
                All events
              </button>
              <button
                onClick={() => {
                  setMsOnly(true);
                }}
                style={tabMsStyle}
              >
                Milestones
              </button>
            </div>
          </div>

          <div style={{ padding: '6px 22px 22px' }}>
            {legs.map((lg) => (
              <div key={lg.key} style={{ position: 'relative', paddingTop: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0 0 12px 34px' }}>
                  <span style={lg.modeChipStyle}>
                    <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke={lg.modeFg} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                      <path d={lg.modeIcon} />
                    </svg>
                  </span>
                  <span style={{ font: "600 12.5px 'Instrument Sans'", color: lg.titleFg }}>{lg.label}</span>
                  <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B', letterSpacing: '.04em' }}>{lg.place}</span>
                  <span style={{ flex: 1, height: '1px', background: '#E1EAEA' }} />
                  <span style={{ fontSize: '11px', color: '#64748B' }}>{lg.span}</span>
                </div>

                {lg.events.map((e, i) => (
                  <div key={i} style={{ position: 'relative', display: 'grid', gridTemplateColumns: '34px 92px 1fr', columnGap: 0, paddingBottom: '16px' }}>
                    <span style={e.railStyle} />
                    <span style={e.nodeStyle} />
                    <div style={{ paddingTop: '1px' }}>
                      <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: e.timeFg, letterSpacing: '.01em' }}>{e.date}</div>
                      <div style={{ marginTop: '2px', font: "400 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>{e.time}</div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', flexWrap: 'wrap' }}>
                        <span style={{ font: "600 13px 'Instrument Sans'", color: e.labelFg, letterSpacing: '-.01em' }}>{e.plain}</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', height: '17px', padding: '0 6px', borderRadius: '4px', background: e.chipBg, color: e.chipFg, font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.06em' }}>{e.src}</span>
                        {!!e.reconKey && (
                          <button
                            onClick={() => {
                              toggleRecon(e.reconKey!);
                            }}
                            style={{ height: '19px', padding: '0 7px', borderRadius: '5px', border: '1px solid #E1EAEA', background: '#F0F4F4', font: "500 10px 'IBM Plex Mono',monospace", color: '#B45309', letterSpacing: '.03em', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            {openEvents.has(e.reconKey) ? '2 sources ▲' : '2 sources ▼'}
                          </button>
                        )}
                      </div>
                      <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '11.5px', color: '#64748B' }}>{e.where}</span>
                      </div>
                      {e.recon.length > 0 && (
                        <div style={{ marginTop: '10px', border: '1px solid #E1EAEA', borderRadius: '9px', overflow: 'hidden', animation: 'tl-rise .18s ease-out' }}>
                          <div style={{ padding: '7px 12px', background: '#F0F4F4', borderBottom: '1px solid #E1EAEA', font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.09em', textTransform: 'uppercase', color: '#64748B' }}>
                            Reported by 2 sources
                          </div>
                          {e.recon.map((r) => {
                            const rsc = SRC[r.src];
                            return (
                              <div key={r.src} style={{ display: 'flex', alignItems: 'center', gap: '11px', padding: '9px 12px', borderBottom: '1px solid #E1EAEA' }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', height: '18px', padding: '0 7px', borderRadius: '4px', background: rsc.bg, color: rsc.fg, font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.06em' }}>{r.src}</span>
                                <span style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: '#64748B' }}>{r.when}</span>
                                <span style={{ flex: 1 }} />
                                <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", padding: '2px 6px', borderRadius: '4px', background: r.tag === 'used' ? '#DEF4E8' : '#FBF0D6', color: r.tag === 'used' ? '#15803D' : '#B45309' }}>
                                  {r.tag === 'used' ? 'used as truth' : `later by ${r.tag}`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {lg.live && c.pos && (
                  <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: '34px 1fr', paddingBottom: '18px' }}>
                    <span style={{ position: 'absolute', left: '9px', top: 0, bottom: 0, width: '2px', background: 'linear-gradient(#587B7F,#709FA2 40%,transparent)' }} />
                    <span style={{ position: 'relative', width: '18px', height: '18px', marginLeft: '1px', borderRadius: '50%', background: '#F2BD7A', border: '3px solid #fff', boxShadow: '0 0 0 1px #F0F4F4', zIndex: 2 }}>
                      <span style={{ position: 'absolute', inset: '-3px', borderRadius: '50%', background: '#F2BD7A', opacity: 0.35, animation: 'tl-ping 2.2s ease-out infinite' }} />
                    </span>
                    <div style={{ background: '#2B3E40', borderRadius: '11px', padding: '16px 18px', color: '#F0F4F4', position: 'relative', overflow: 'hidden' }}>
                      <span style={{ position: 'absolute', top: 0, bottom: 0, width: '70px', background: 'linear-gradient(90deg,transparent,rgba(255,255,255,.045),transparent)', animation: 'tl-sheen 5.5s ease-in-out infinite' }} />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '14px' }}>
                        <span style={{ font: "600 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.12em', color: '#F2BD7A' }}>LIVE POSITION</span>
                        <span style={{ fontSize: '11px', color: '#99C3C3' }}>AIS ping 6 minutes ago</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '16px' }}>
                        <span style={{ font: "600 17px 'Instrument Sans'", letterSpacing: '-.02em' }}>{c.vessel}</span>
                        <span style={{ font: "500 12px 'IBM Plex Mono',monospace", color: '#C3D5D6' }}>Voy {c.voy} · IMO {c.imo}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '14px' }}>
                        {[
                          { k: 'Position', v: c.pos.lat, fg: '#F0F4F4' },
                          { k: 'Longitude', v: c.pos.lon, fg: '#F0F4F4' },
                          { k: 'Speed', v: c.pos.speed, fg: '#709FA2' },
                          { k: 'To go', v: c.pos.togo, fg: '#F2BD7A' },
                        ].map((m) => (
                          <div key={m.k}>
                            <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.09em', color: '#64748B', textTransform: 'uppercase', marginBottom: '5px' }}>{m.k}</div>
                            <div style={{ font: "600 14px 'IBM Plex Mono',monospace", color: m.fg, letterSpacing: '.01em' }}>{m.v}</div>
                          </div>
                        ))}
                      </div>
                      <div style={{ marginTop: '16px', height: '1px', background: 'rgba(255,255,255,.09)' }} />
                      <div style={{ marginTop: '13px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ flex: 1, height: '5px', borderRadius: '3px', background: 'rgba(255,255,255,.1)', position: 'relative', overflow: 'hidden' }}>
                          <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${c.pos.pct}%`, background: 'linear-gradient(90deg,#587B7F,#709FA2)', borderRadius: '3px' }} />
                        </span>
                        <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#C3D5D6' }}>{c.pos.pct}% sailed</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {!!c.chart && (
            <div style={{ background: '#1E2D2F', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden' }}>
              <iframe src="/voyage-map.html?mode=mini" title="Voyage chart" style={{ width: '100%', height: '186px', border: 0, display: 'block' }} />
              <button
                onClick={() => {
                  navigate(AppRoutes.map);
                }}
                style={{ width: '100%', height: '38px', border: 0, borderTop: '1px solid rgba(255,255,255,.08)', background: '#2B3E40', color: '#C3D5D6', font: "500 11.5px 'Instrument Sans'", display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}
              >
                Open live map
                <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 5l5 5-5 5" />
                </svg>
              </button>
            </div>
          )}

          <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '16px 18px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
            <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B', marginBottom: '14px' }}>Key dates</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}>
              {dates.map((k) => (
                <div key={k.label} style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
                  <span style={{ fontSize: '12px', color: '#64748B', flex: 'none', width: '112px' }}>{k.label}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", color: k.fg, letterSpacing: '.01em' }}>{k.value}</div>
                    <div style={{ marginTop: '2px', fontSize: '10.5px', color: k.subFg }}>{k.sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '16px 18px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
            <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B', marginBottom: '14px' }}>References</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
              {[
                { label: 'Bill of Lading', value: c.bl },
                { label: 'Booking', value: c.bkg },
                { label: 'Vessel / voyage', value: `${c.vessel} · ${c.voy}` },
                { label: 'IMO', value: c.imo },
                { label: 'Your reference', value: c.ref },
                { label: 'Shipper', value: c.shipper },
                { label: 'Consignee', value: c.consignee },
              ].map((r) => (
                <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '12px', color: '#64748B', flex: 'none', width: '112px' }}>{r.label}</span>
                  <span style={{ font: "500 12px 'IBM Plex Mono',monospace", color: '#1E293B', letterSpacing: '.02em', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '16px 18px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
            <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B', marginBottom: '14px' }}>Holds &amp; charges</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {holds.map((h) => (
                <div key={h.label} style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: h.ok ? '#587B7F' : '#EF4444' }} />
                  <span style={{ fontSize: '12.5px', color: '#64748B', flex: 1 }}>{h.label}</span>
                  <span style={{ font: "500 10px 'IBM Plex Mono',monospace", padding: '2px 7px', borderRadius: '4px', background: h.ok ? '#DEF4E8' : '#FBE1E5', color: h.ok ? '#15803D' : '#DC2626', letterSpacing: '.03em' }}>{h.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '16px 18px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
              <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B' }}>Documents</span>
              <span style={{ flex: 1 }} />
              <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#4B686C' }}>{docs.filter((d) => d.ok).length} of {docs.length}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {docs.map((doc) => (
                <div key={doc.label} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', border: '1px solid #E1EAEA', borderRadius: '8px' }}>
                  <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke={doc.ok ? '#587B7F' : '#C4851A'} strokeWidth={1.5} strokeLinejoin="round">
                    <path d="M5 3h6l4 4v10H5z" />
                    <path d="M11 3v4h4" />
                  </svg>
                  <span style={{ fontSize: '12.5px', color: '#64748B', flex: 1 }}>{doc.label}</span>
                  <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", padding: '2px 7px', borderRadius: '4px', background: doc.ok ? '#DEF4E8' : '#FBF0D6', color: doc.ok ? '#15803D' : '#B45309', letterSpacing: '.04em' }}>{doc.state}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: '#F0F4F4', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '16px 18px' }}>
            <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', textTransform: 'uppercase', color: '#64748B', marginBottom: '13px' }}>Data sources</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sources.map((s) => (
                <div key={s.name} style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', height: '19px', padding: '0 7px', borderRadius: '5px', background: SRC[s.name].bg, color: SRC[s.name].fg, font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.06em' }}>{s.name}</span>
                  <span style={{ flex: 1, height: '1px', background: '#C3D5D6' }} />
                  <span style={{ font: "500 10.5px 'IBM Plex Mono',monospace", color: '#64748B' }}>{s.age}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
