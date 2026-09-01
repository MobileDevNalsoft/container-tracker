// The "Live map" screen — ported from the `isMap` block in Tideline.dc.html.
// The chart itself is the self-contained voyage-map.html D3 prototype, served
// verbatim from public/ and embedded via iframe exactly as the source does.
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { clickableRow } from '@/shared/ui/clickableRow';
import { CONTAINERS } from '../domain/containers-data';
import { VIEWS, etaOf } from '../domain/derive';
import { fmtD, fmtT } from '../domain/format';

const LAYERS: Array<[string, boolean]> = [
  ['Vessels', true],
  ['Ports', true],
  ['Rail legs', true],
  ['Congestion', false],
];

export function MapPage(): React.ReactElement {
  const navigate = useNavigate();
  const waterView = VIEWS.find((v) => v.k === 'water')!;
  const onWater = CONTAINERS.filter(waterView.f);

  return (
    <div style={{ position: 'relative', height: 'calc(100vh - 58px)', background: '#1E2D2F', overflow: 'hidden' }}>
      <iframe src="/voyage-map.html" title="Live voyage chart" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} />

      <div style={{ position: 'absolute', top: '18px', left: '18px', width: '306px', background: 'rgba(10,16,22,.92)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,.1)', borderRadius: '12px', overflow: 'hidden' }}>
        <div style={{ padding: '13px 15px', borderBottom: '1px solid rgba(255,255,255,.08)', display: 'flex', alignItems: 'center', gap: '9px' }}>
          <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.13em', color: '#99C3C3' }}>ON THE WATER</span>
          <span style={{ flex: 1 }} />
          <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#709FA2' }}>{onWater.length} vessels</span>
        </div>
        {onWater.map((c) => {
          const active = c.id === 'c1';
          const eta = etaOf(c);
          return (
            <div
              key={c.id}
              {...clickableRow(() => {
                navigate(AppRoutes.trackingDetail(c.id));
              })}
              style={{
                padding: '13px 15px', borderBottom: '1px solid rgba(255,255,255,.06)', cursor: 'pointer',
                background: active ? 'rgba(242,189,122,.07)' : 'transparent',
                borderLeft: `2px solid ${active ? '#F2BD7A' : 'transparent'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '7px' }}>
                <span style={{ font: "600 12px 'IBM Plex Mono',monospace", letterSpacing: '.03em', color: '#F0F4F4' }}>{c.no}</span>
                <span style={{ flex: 1 }} />
                <span style={{ display: 'inline-flex', alignItems: 'center', height: '17px', padding: '0 7px', borderRadius: '4px', background: active ? 'rgba(242,189,122,.16)' : 'rgba(112,159,162,.14)', color: active ? '#F2BD7A' : '#709FA2', font: "500 9px 'IBM Plex Mono',monospace", letterSpacing: '.08em' }}>
                  {active ? 'FOCUSED' : 'AIS'}
                </span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#C3D5D6', marginBottom: '9px' }}>{`${c.vessel} · ${c.voy}`}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                <span style={{ flex: 1, height: '3px', borderRadius: '2px', background: 'rgba(255,255,255,.12)', position: 'relative' }}>
                  <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${c.pos ? c.pos.pct : 44}%`, borderRadius: '2px', background: '#709FA2' }} />
                </span>
                <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#99C3C3', whiteSpace: 'nowrap' }}>ETA {fmtD(eta)} {fmtT(eta)}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ position: 'absolute', top: '18px', right: '18px', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: '6px', padding: '6px', background: 'rgba(10,16,22,.92)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,.1)', borderRadius: '10px' }}>
          {LAYERS.map(([label, on]) => (
            <button
              key={label}
              style={{ height: '26px', padding: '0 11px', borderRadius: '7px', border: 0, whiteSpace: 'nowrap', background: on ? 'rgba(112,159,162,.16)' : 'transparent', color: on ? '#709FA2' : '#99C3C3', font: "500 11px 'Instrument Sans'" }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ padding: '11px 14px', background: 'rgba(10,16,22,.92)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,.1)', borderRadius: '10px', textAlign: 'right' }}>
          <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', color: '#99C3C3', marginBottom: '6px' }}>NEXT MILESTONE</div>
          <div style={{ font: "600 13px 'Instrument Sans'", color: '#F0F4F4' }}>Berth at Nhava Sheva</div>
          <div style={{ marginTop: '3px', font: "500 11px 'IBM Plex Mono',monospace", color: '#F2BD7A' }}>est 06 Aug · in 2d 22h</div>
        </div>
      </div>

      <div style={{ position: 'absolute', bottom: '18px', right: '18px', padding: '9px 13px', background: 'rgba(10,16,22,.9)', border: '1px solid rgba(255,255,255,.1)', borderRadius: '8px', font: "500 10px 'IBM Plex Mono',monospace", color: '#587B7F' }}>
        Natural Earth basemap · AIS via 4 providers
      </div>
    </div>
  );
}
