// The "Shared view" preview — ported from the `isShare` block in
// Tideline.dc.html, including its `shareVals` view-model logic. Always shows
// the first sample container, matching the source prototype.
import { CONTAINERS } from '../domain/containers-data';
import { IDX } from '../domain/constants';
import { etaOf, timeline } from '../domain/derive';
import { fmtD, rel } from '../domain/format';

const STEPS = [
  { label: 'Booked', at: 'booked' },
  { label: 'Picked up & loaded', at: 'loaded' },
  { label: 'On the water', at: 'departed' },
  { label: 'Arrived at port', at: 'pod_arrive' },
  { label: 'Delivered', at: 'gate_out' },
];

const TIMELINE_KEYS = ['booked', 'gate_in', 'loaded', 'departed', 'ts_arrive', 'ts_depart', 'pod_arrive', 'discharged', 'customs', 'available', 'rail_arrive', 'gate_out'];

const PLAIN: Record<string, string> = {
  booked: 'Shipment booked',
  gate_in: 'Container arrived at Shanghai port',
  loaded: 'Loaded onto the ship',
  departed: 'Left Shanghai',
  ts_arrive: 'Reached Singapore for transfer',
  ts_depart: 'Left Singapore on the connecting ship',
  pod_arrive: 'Ship arrives at Nhava Sheva',
  discharged: 'Unloaded at Nhava Sheva',
  customs: 'Customs cleared',
  available: 'Ready for pickup',
  rail_arrive: 'Arrives at ICD Tughlakabad, Delhi',
  gate_out: 'Delivered to you',
};

export function SharePage(): React.ReactElement {
  const c = CONTAINERS[0]!;
  const tl = timeline(c);
  const atIdx = IDX[c.at]!;
  const eta = etaOf(c);
  const dest = c.icd || c.pod;

  const doneCount = STEPS.filter((s) => IDX[s.at]! <= atIdx).length;
  const events = tl.filter((e) => TIMELINE_KEYS.includes(e.m.key));
  const pct = (((doneCount - 1 + 0.5) / (STEPS.length - 1)) * 100).toFixed(1);

  return (
    <div style={{ padding: '28px 24px 70px' }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '11px', marginBottom: '14px' }}>
          <span style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.14em', color: '#64748B' }}>WHAT YOUR CUSTOMER SEES</span>
          <span style={{ flex: 1, height: '1px', background: '#C3D5D6' }} />
          <span style={{ fontSize: '12px', color: '#64748B' }}>Read-only · no login · auto-updates</span>
        </div>

        <div style={{ border: '1px solid #C3D5D6', borderRadius: '14px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(13,20,26,.10)', background: '#fff' }}>
          <div style={{ height: '42px', display: 'flex', alignItems: 'center', gap: '12px', padding: '0 14px', background: '#E1EAEA', borderBottom: '1px solid #C3D5D6' }}>
            <span style={{ display: 'flex', gap: '6px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#E5B070' }} />
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#F2BD7A' }} />
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#22C55E' }} />
            </span>
            <span style={{ flex: 1, maxWidth: '420px', height: '25px', display: 'flex', alignItems: 'center', gap: '7px', padding: '0 10px', borderRadius: '13px', background: '#fff', border: '1px solid #C3D5D6', font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>
              <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="#587B7F" strokeWidth={1.8}>
                <rect x={5} y={9} width={10} height={7} rx={1.5} />
                <path d="M7.5 9V7a2.5 2.5 0 0 1 5 0v2" />
              </svg>
              tideline.link/s/8f2a-nalsoft
            </span>
            <span style={{ flex: 1 }} />
          </div>

          <div style={{ padding: '44px 56px 52px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '38px' }}>
              <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: '#1E293B', display: 'grid', placeItems: 'center', font: "700 12px 'Instrument Sans'", color: '#fff' }}>N</span>
              <span style={{ font: "600 14px 'Instrument Sans'" }}>Nalsoft Logistics</span>
              <span style={{ flex: 1 }} />
              <span style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.1em', color: '#94A3B8' }}>TRACKING BY NALSOFT</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: '44px', alignItems: 'start', marginBottom: '44px' }}>
              <div>
                <h2 style={{ margin: 0, font: "700 33px/1.14 'Instrument Sans'", letterSpacing: '-.035em' }}>Your container is on the water</h2>
                <p style={{ margin: '13px 0 0', fontSize: '15px', lineHeight: 1.55, color: '#64748B' }}>
                  Arriving {dest.name} on Thursday 6 August, then by rail to Delhi.
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '16px', padding: '10px 13px', borderRadius: '9px', background: '#FBF0D6', border: '1px solid #C7B481' }}>
                  <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#B45309" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none' }}>
                    <circle cx={10} cy={10} r={7} />
                    <path d="M10 6.6v4M10 13.4h.01" />
                  </svg>
                  <span style={{ fontSize: '12.5px', color: '#B45309' }}>Revised from 4 August — the ship met congestion on the Colombo rotation.</span>
                </div>
              </div>
              <div style={{ border: '1px solid #C3D5D6', borderRadius: '12px', padding: '20px 22px', background: '#F0F4F4' }}>
                <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', color: '#64748B', marginBottom: '10px' }}>ARRIVING</div>
                <div style={{ font: "700 30px/1 'Instrument Sans'", letterSpacing: '-.035em' }}>{fmtD(eta)}</div>
                <div style={{ marginTop: '7px', fontSize: '12.5px', color: '#64748B' }}>estimated · {rel(eta)}</div>
                <div style={{ height: '1px', background: '#C3D5D6', margin: '16px 0' }} />
                <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.03em' }}>{c.no}</div>
                <div style={{ marginTop: '4px', fontSize: '12px', color: '#64748B' }}>{`${c.vessel} · ${c.voy}`}</div>
              </div>
            </div>

            <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', marginBottom: '46px' }}>
              <span style={{ position: 'absolute', left: '8px', right: 'calc(20% - 8px)', top: '7px', height: '2px', background: '#C3D5D6', borderRadius: '1px' }}>
                <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: 'linear-gradient(90deg,#587B7F,#709FA2)', borderRadius: '1px' }} />
              </span>
              {STEPS.map((s, i) => {
                const on = IDX[s.at]! <= atIdx;
                const cur = i === doneCount - 1;
                return (
                  <div key={s.label} style={{ position: 'relative', paddingRight: '14px' }}>
                    <div
                      style={{
                        width: cur ? '18px' : '14px', height: cur ? '18px' : '14px', borderRadius: '50%', zIndex: 2, position: 'relative',
                        background: cur ? '#F2BD7A' : on ? '#587B7F' : '#fff', border: on || cur ? '3px solid #fff' : '2px solid #99C3C3',
                        boxShadow: cur ? '0 0 0 1px #F2BD7A' : on ? '0 0 0 1px #587B7F' : 'none',
                      }}
                    />
                    <div style={{ marginTop: '15px', fontSize: '13px', color: on ? '#1E293B' : '#64748B', fontWeight: cur ? 600 : on ? 500 : 400 }}>{s.label}</div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: '44px', alignItems: 'start' }}>
              <div>
                <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', color: '#64748B', marginBottom: '18px' }}>JOURNEY SO FAR</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                  {events.map((e) => (
                    <div key={e.m.key} style={{ display: 'flex', gap: '14px', paddingBottom: '15px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', marginTop: '4px', flex: 'none', background: e.done ? '#587B7F' : '#fff', border: e.done ? '0' : '2px dashed #99C3C3' }} />
                      <div style={{ minWidth: 0, marginTop: '-3px' }}>
                        <div style={{ font: "500 13.5px 'Instrument Sans'", color: e.done ? '#1E293B' : '#64748B' }}>{PLAIN[e.m.key] || e.m.plain}</div>
                        <div style={{ marginTop: '2px', font: "400 11.5px 'IBM Plex Mono',monospace", color: '#64748B' }}>
                          {(e.done ? '' : 'expected ') + fmtD(e.t)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ border: '1px solid #C3D5D6', borderRadius: '12px', padding: '20px 22px' }}>
                <div style={{ font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.11em', color: '#64748B', marginBottom: '15px' }}>SHIPMENT DETAILS</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {[
                    { k: 'Container', v: c.no },
                    { k: 'Ship', v: `${c.vessel} (voyage ${c.voy})` },
                    { k: 'From', v: `${c.pol.name}, China` },
                    { k: 'To', v: `${dest.name}, India` },
                    { k: 'Goods', v: c.cargo },
                  ].map((f) => (
                    <div key={f.k}>
                      <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '3px' }}>{f.k}</div>
                      <div style={{ fontSize: '12.5px', color: '#1E293B' }}>{f.v}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ marginTop: '44px', paddingTop: '20px', borderTop: '1px solid #E1EAEA', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ position: 'relative', width: '6px', height: '6px', borderRadius: '50%', background: '#587B7F' }}>
                <span style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: '#587B7F', animation: 'tl-ping 2s ease-out infinite' }} />
              </span>
              <span style={{ fontSize: '12px', color: '#64748B' }}>
                Updated 2 minutes ago · milestones from the carrier, the terminal, vessel AIS and Indian Railways
              </span>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: '12px', color: '#64748B' }}>Questions? ops@nalsoft.net</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
