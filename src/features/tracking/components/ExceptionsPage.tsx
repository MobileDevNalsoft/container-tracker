// The "Exceptions" screen — ported from the `isExc` block in Tideline.dc.html.
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { clickableRow } from '@/shared/ui/clickableRow';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS, IDX, SEV } from '../domain/constants';
import { carrierBadgeLabel, etaOf, pillStyle, statusOf } from '../domain/derive';
import { fmtD } from '../domain/format';
import type { ContainerFlag, ContainerRecord, Severity } from '../domain/types';

interface ExcItem {
  container: ContainerRecord;
  flag: ContainerFlag;
}

const GROUPS: Array<{ sev: Severity; label: string; note: string }> = [
  { sev: 'critical', label: 'Critical', note: 'money is leaking right now' },
  { sev: 'warn', label: 'Watch', note: 'act in the next 48 hours' },
  { sev: 'info', label: 'For information', note: 'no cost impact yet' },
];

export function ExceptionsPage(): React.ReactElement {
  const navigate = useNavigate();
  const attention = CONTAINERS.filter((c) => c.flags.length > 0).length;

  const groups = GROUPS.map((g) => {
    const items: ExcItem[] = [];
    CONTAINERS.forEach((c) => {
      c.flags.filter((f) => f.sev === g.sev).forEach((f) => {
        items.push({ container: c, flag: f });
      });
    });
    return { ...g, items };
  }).filter((g) => g.items.length > 0);

  return (
    <div style={{ padding: '26px 24px 70px', maxWidth: '1200px' }}>
      <div style={{ marginBottom: '22px' }}>
        <h1 style={{ margin: '0 0 5px', font: "700 25px/1.1 'Instrument Sans'", letterSpacing: '-.028em' }}>Exceptions</h1>
        <p style={{ margin: 0, fontSize: '13px', color: '#64748B' }}>
          {attention} of {CONTAINERS.length} tracked containers need a decision today · ₹41,200 exposed
        </p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {groups.map((g) => {
          const s = SEV[g.sev];
          return (
            <div key={g.sev} style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 18px', background: s.bg, borderBottom: `1px solid ${s.bd}` }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: s.dot }} />
                <span style={{ font: "700 13px 'Instrument Sans'", letterSpacing: '-.01em', color: s.fg, whiteSpace: 'nowrap' }}>{g.label}</span>
                <span style={{ fontSize: '12.5px', color: s.fg, opacity: 0.75, whiteSpace: 'nowrap' }}>— {g.note}</span>
                <span style={{ flex: 1 }} />
                <span style={{ font: "500 10.5px 'IBM Plex Mono',monospace", color: s.fg, opacity: 0.75 }}>
                  {g.items.length} item{g.items.length === 1 ? '' : 's'}
                </span>
              </div>
              {g.items.map(({ container: c, flag: f }) => {
                const carrier = CARRIERS[c.cc]!;
                const status = statusOf(c);
                const eta = etaOf(c);
                const atIdx = IDX[c.at]!;
                const arrived = atIdx >= IDX.pod_arrive!;
                const etaLabel = `${arrived && atIdx > IDX.pod_arrive! ? 'Arrived ' : 'ETA '}${fmtD(eta)}`;
                const dest = c.icd || c.pod;
                return (
                  <div
                    key={f.key}
                    {...clickableRow(() => {
                      navigate(AppRoutes.trackingDetail(c.id));
                    })}
                    style={{ display: 'grid', gridTemplateColumns: '200px 1fr 168px 132px', alignItems: 'center', gap: '18px', padding: '15px 18px', borderBottom: '1px solid #E1EAEA', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                      <span style={{ width: '30px', height: '22px', flex: 'none', borderRadius: '4px', background: carrier.bg, color: carrier.fg, font: "600 9px/22px 'IBM Plex Mono',monospace", textAlign: 'center', letterSpacing: '.03em' }}>
                        {carrierBadgeLabel(c)}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.03em', whiteSpace: 'nowrap' }}>{c.no}</div>
                        <div style={{ marginTop: '2px', fontSize: '10.5px', color: '#64748B', whiteSpace: 'nowrap' }}>{`${c.iso} · ${c.ctype}`}</div>
                      </div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '4px', flexWrap: 'wrap' }}>
                        <span style={{ font: "600 13px 'Instrument Sans'", letterSpacing: '-.01em' }}>{f.label}</span>
                        <span style={pillStyle(status)}>{status}</span>
                      </div>
                      <div style={{ fontSize: '12px', lineHeight: 1.45, color: '#64748B' }}>{f.detail}</div>
                    </div>
                    <div>
                      <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", letterSpacing: '.03em' }}>{`${c.pol.code} → ${dest.code}`}</div>
                      <div style={{ marginTop: '3px', fontSize: '11px', color: '#64748B' }}>{etaLabel}</div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button style={{ height: '29px', padding: '0 13px', borderRadius: '7px', border: 0, background: s.dot, color: '#fff', font: "600 12px 'Instrument Sans'", whiteSpace: 'nowrap' }}>
                        {f.act}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
