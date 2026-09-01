// The "Track a container" landing screen — ported from the `isAdd` block in
// Tideline.dc.html, including its `submitTrack`/detection logic.
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { ApiError } from '@/shared/api/api-error';
import { clickableRow } from '@/shared/ui/clickableRow';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS, OWNER, SRC } from '../domain/constants';
import { etaOf, statusOf, timeline } from '../domain/derive';
import { checkDigit, fmtD, pretty } from '../domain/format';
import type { ContainerRecord, SourceName, TrackingRequest } from '../domain/types';
import { useTrackError, useTrackFix, useTrackingReqs, useTrackingStore } from '../store/tracking-store';
import { useLiveContainer } from '../api/jsoncargo.queries';
import { isEmptyLiveSnapshot } from '../api/jsoncargo.transformers';
import { JSONCARGO_SHIPPING_LINES, shippingLineForCarrierName, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';

type SearchMode = 'container' | 'bol';

const SAMPLE_NUMBER = 'MSCU7314020';

function detection(track: string): { text: string | null; ok: boolean } {
  const tokens = track
    .trim()
    .toUpperCase()
    .split(/[\s,;]+/)
    .map((t) => t.replace(/-/g, ''))
    .filter(Boolean);
  const rawT = tokens.length === 1 ? tokens[0]! : '';
  if (tokens.length > 1) return { text: `${tokens.length} numbers detected`, ok: true };
  if (/^[A-Z]{4}\d{7}$/.test(rawT)) {
    const want = checkDigit(rawT.slice(0, 10));
    const ok = want === Number(rawT[10]);
    return { text: ok ? `${OWNER[rawT.slice(0, 4)] || 'Unlisted owner'} · check digit ✓` : `check digit should be ${want}`, ok };
  }
  if (rawT.length >= 4 && OWNER[rawT.slice(0, 4)]) return { text: `${OWNER[rawT.slice(0, 4)]} · keep typing`, ok: true };
  return { text: null, ok: true };
}

function trackButtonLabel(track: string): string {
  const tokens = track.trim().toUpperCase().split(/[\s,;]+/).filter(Boolean);
  return tokens.length > 1 ? `Track ${tokens.length} containers` : 'Track shipment';
}

interface RequestCardModel {
  req: TrackingRequest;
  container: ContainerRecord | null;
}

function QuickAction({ icon, label }: { icon: React.ReactNode; label: string }): React.ReactElement {
  const hover = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '7px', border: 0, background: 'transparent', padding: 0, font: "500 12.5px 'Instrument Sans'", color: '#64748B', whiteSpace: 'nowrap' },
    { color: '#4B686C' },
  );
  return (
    <button style={hover.style} onMouseEnter={hover.onMouseEnter} onMouseLeave={hover.onMouseLeave}>
      {icon}
      {label}
    </button>
  );
}

function RequestCard({ model, rawInput }: { model: RequestCardModel; rawInput: string }): React.ReactElement {
  const navigate = useNavigate();
  const { req, container } = model;
  const isFocused = rawInput && req.no.replace(/\s/g, '') === rawInput;
  const style: CSSProperties = {
    background: '#fff',
    border: `1px solid ${req.state === 'fail' ? '#D1A3AB' : isFocused ? '#99C3C3' : '#C3D5D6'}`,
    borderRadius: '12px',
    padding: '17px 20px 18px',
    boxShadow: '0 1px 2px rgba(13,20,26,.04)',
    cursor: req.state === 'ok' ? 'pointer' : 'default',
    animation: req.when === 'Just now' ? 'tl-rise .22s ease-out' : 'none',
  };
  const kind = req.kind || 'Container';
  const boxes = `${req.boxes || 1} ${(req.boxes ?? 1) > 1 ? 'containers' : 'container'}`;

  const isActionable = req.state === 'ok' && !!container;
  return (
    <div
      style={style}
      {...(isActionable
        ? clickableRow(() => {
            navigate(AppRoutes.trackingDetail(container!.id));
          })
        : {})}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '11px', flexWrap: 'wrap' }}>
        <span style={{ font: "600 15px 'IBM Plex Mono',monospace", letterSpacing: '.04em' }}>{pretty(req.no)}</span>
        <span style={{ fontSize: '12.5px', color: '#64748B' }}>{kind}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '21px', padding: '0 8px', borderRadius: '5px', background: '#E1EAEA', font: "500 10.5px 'IBM Plex Mono',monospace", color: '#64748B' }}>
          <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="#94A3B8" strokeWidth={1.5}>
            <rect x={3.5} y={6.5} width={13} height={7.5} />
            <path d="M6.5 6.5v7.5M9.5 6.5v7.5M12.5 6.5v7.5" />
          </svg>
          {boxes}
        </span>
        <span style={{ flex: 1 }} />
        <span style={{ font: "500 10.5px 'IBM Plex Mono',monospace", color: '#94A3B8', whiteSpace: 'nowrap' }}>{req.when}</span>
        {req.state === 'search' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '5px', background: '#EEE0C0', color: '#6B5D3E', border: '1px solid #DAC69A', font: "600 10.5px 'Instrument Sans'", whiteSpace: 'nowrap' }}>
            Looking up
          </span>
        )}
        {req.state === 'fail' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 11px', borderRadius: '6px', background: '#FBE1E5', color: '#DC2626', border: '1px solid #D1A3AB', font: "600 12px 'Instrument Sans'", whiteSpace: 'nowrap' }}>
            Not found
          </span>
        )}
        {req.state === 'ok' && container && (
          <span style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 11px', borderRadius: '5px', font: "600 12px 'Instrument Sans'", background: '#DEF4E8', color: '#15803D', border: '1px solid #95BEA7', whiteSpace: 'nowrap' }}>
            {statusOf(container)}
          </span>
        )}
      </div>

      <div style={{ marginTop: '7px', fontSize: '12.5px', color: '#64748B' }}>
        {req.state === 'search' && `${req.carrier || 'Detecting carrier'} · querying 4 sources`}
        {req.state === 'fail' && (req.carrier || 'Unrecognised owner prefix')}
        {req.state === 'ok' && container && `${CARRIERS[container.cc]!.name} (${container.no.slice(0, 4)})`}
      </div>

      {req.state === 'ok' && container && (() => {
        const tl = timeline(container);
        const atIdx = tl.findIndex((e) => e.m.key === container.at);
        const dep = tl.find((e) => e.m.key === 'departed');
        const arr = tl.find((e) => e.m.key === 'pod_arrive');
        const arrivedIdx = tl.findIndex((e) => e.m.key === 'pod_arrive');
        const eta = etaOf(container);
        const dest = container.icd || container.pod;
        const pctFill = atIdx >= tl.length - 1 ? 100 : arrivedIdx >= 0 && atIdx >= arrivedIdx ? 82 : dep?.done ? 52 : 8;
        return (
          <div style={{ marginTop: '18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ font: "600 14.5px 'Instrument Sans'", letterSpacing: '-.015em', whiteSpace: 'nowrap' }}>{container.pol.name}</span>
              <span style={{ width: '11px', height: '11px', flex: 'none', borderRadius: '50%', border: '2px solid #587B7F', background: '#fff' }} />
              <span style={{ flex: 1, height: '2px', background: '#C3D5D6', borderRadius: '1px', position: 'relative' }}>
                <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pctFill}%`, background: '#587B7F', borderRadius: '1px' }} />
              </span>
              <svg width="14" height="16" viewBox="0 0 14 16" fill="none" style={{ flex: 'none' }}>
                <path d="M7 1c-2.6 0-4.7 2.1-4.7 4.7C2.3 9 7 15 7 15s4.7-6 4.7-9.3C11.7 3.1 9.6 1 7 1Z" fill="#F2BD7A" />
                <circle cx={7} cy={5.6} r={1.7} fill="#fff" />
              </svg>
              <span style={{ font: "600 14.5px 'Instrument Sans'", letterSpacing: '-.015em', whiteSpace: 'nowrap' }}>{dest.name}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ height: '19px', padding: '0 7px', borderRadius: '4px', background: '#EEF2F6', color: '#3F5A73', font: "600 9.5px/19px 'IBM Plex Mono',monospace", letterSpacing: '.08em' }}>POL</span>
                <span style={{ fontSize: '12px', color: '#64748B' }}>{dep?.done ? `Departed ${fmtD(dep.t)} ${new Date(dep.t).getUTCFullYear()}` : 'Not sailed yet'}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '12px', color: '#64748B' }}>
                  {arrivedIdx >= 0 && atIdx > arrivedIdx && arr ? `Arrived ${fmtD(arr.t)} ${new Date(arr.t).getUTCFullYear()}` : `ETA ${fmtD(eta)} ${new Date(eta).getUTCFullYear()}`}
                </span>
                <span style={{ height: '19px', padding: '0 7px', borderRadius: '4px', background: '#EEF2F6', color: '#3F5A73', font: "600 9.5px/19px 'IBM Plex Mono',monospace", letterSpacing: '.08em' }}>POD</span>
              </div>
            </div>
          </div>
        );
      })()}

      {req.state === 'search' && (
        <div style={{ marginTop: '16px' }}>
          <div style={{ height: '5px', borderRadius: '3px', background: '#E1EAEA', overflow: 'hidden', position: 'relative' }}>
            <span style={{ position: 'absolute', top: 0, bottom: 0, width: '34%', borderRadius: '3px', background: 'linear-gradient(90deg,#587B7F,#709FA2)', animation: 'tl-sheen 1.4s ease-in-out infinite' }} />
          </div>
          <div style={{ marginTop: '11px', display: 'flex', alignItems: 'center', gap: '9px', flexWrap: 'wrap' }}>
            {(['Carrier', 'Terminal', 'AIS', 'Rail'] as SourceName[]).map((name) => (
              <span key={name} style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '5px', background: SRC[name].bg, color: SRC[name].fg, font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.06em' }}>
                {name}
              </span>
            ))}
            <span style={{ fontSize: '12px', color: '#64748B' }}>querying live sources…</span>
          </div>
        </div>
      )}

      {req.state === 'fail' && (
        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBE1E5', border: '1px solid #D1A3AB' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '12.5px', lineHeight: 1.5, color: '#DC2626', flex: 1 }}>
            {req.carrier
              ? `We could not find any tracking details for this number on ${req.carrier}. Double-check the digits, or try the bill of lading instead.`
              : `The owner prefix ${req.no.slice(0, 4)} is not a registered container owner code. Check for a typo.`}
          </span>
          <button style={{ flex: 'none', height: '27px', padding: '0 11px', borderRadius: '7px', border: '1px solid #D1A3AB', background: '#fff', color: '#DC2626', font: "600 11.5px 'Instrument Sans'", whiteSpace: 'nowrap' }}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

/** Renders a request resolved to a real (non-sample) carrier — fetches
 * current status/ETA/vessel live from JSONCargo. Distinct from `RequestCard`
 * because this data has no lifecycle timeline or exceptions behind it: only
 * what the API actually returns, labeled as such rather than blended in with
 * the sample dataset's rich mock detail.
 *
 * The carrier is a GUESS from the container's 4-letter owner prefix, and
 * that guess can be wrong — an ISO 6346 owner prefix names who originally
 * registered the box, not who is operating it today; containers get leased
 * and interchanged between carriers constantly. JSONCargo also doesn't 404
 * on a wrong carrier, it returns 200 with an empty record, so the only way
 * to recover is to let the user correct the carrier directly. */
function LiveRequestCard({ req }: { req: TrackingRequest }): React.ReactElement {
  const navigate = useNavigate();
  // `req.shippingLine` is set only when the user picked a carrier before
  // searching (TrackPage's carrier selector) — that beats the owner-prefix
  // guess, since it's what actually makes the query exact instead of a guess
  // that can come back empty under the wrong carrier.
  const pickedLine = (req.shippingLine as JsonCargoShippingLine | undefined) ?? null;
  const guessedLine = pickedLine ?? shippingLineForCarrierName(req.carrier ?? '');
  const [shippingLine, setShippingLine] = useState<JsonCargoShippingLine | null>(guessedLine);
  const { data, isPending, isError, error } = useLiveContainer(req.no, shippingLine, true);
  const isEmpty = !!data && isEmptyLiveSnapshot(data);

  const alreadyNavigated = useTrackingStore((s) => !!s.liveNavigatedIds[req.id]);
  const markLiveNavigated = useTrackingStore((s) => s.markLiveNavigated);

  // Navigates straight to the detail page the moment a FRESH search
  // resolves — the user shouldn't have to click "View detail & live map" a
  // second time after already submitting a number. Guarded through the
  // store (not a local ref) because this is a render-time query result, not
  // a one-shot callback: without a guard that survives remounts, hitting
  // "back" from the detail page would land here and immediately bounce
  // forward again on every re-render. Once fired, `alreadyNavigated` makes
  // this card behave like plain history — inline data, manual link only.
  useEffect(() => {
    if (data && !isEmpty && shippingLine && !alreadyNavigated) {
      markLiveNavigated(req.id);
      navigate(AppRoutes.liveDetail(shippingLine, req.no));
    }
  }, [data, isEmpty, shippingLine, alreadyNavigated, markLiveNavigated, navigate, req.id, req.no]);

  return (
    <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '17px 20px 18px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '11px', flexWrap: 'wrap' }}>
        <span style={{ font: "600 15px 'IBM Plex Mono',monospace", letterSpacing: '.04em' }}>{pretty(req.no)}</span>
        <span style={{ fontSize: '11.5px', color: '#64748B' }}>Carrier:</span>
        <select
          aria-label={`Correct the carrier for ${req.no}`}
          value={shippingLine ?? ''}
          onChange={(e) => {
            setShippingLine(e.target.value as JsonCargoShippingLine);
          }}
          style={{ height: '24px', borderRadius: '5px', border: '1px solid #C3D5D6', background: '#F0F4F4', font: "500 11.5px 'Instrument Sans'", color: '#1E293B', padding: '0 6px' }}
        >
          {JSONCARGO_SHIPPING_LINES.map((line) => (
            <option key={line} value={line}>
              {shippingLineLabel(line)}
              {line === pickedLine ? ' (your pick)' : line === guessedLine ? ' (guessed)' : ''}
            </option>
          ))}
        </select>
        <span style={{ flex: 1 }} />
        <span style={{ display: 'inline-flex', alignItems: 'center', height: '19px', padding: '0 7px', borderRadius: '4px', background: '#DEF4E8', color: '#15803D', font: "600 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.05em', whiteSpace: 'nowrap' }}>
          LIVE · JSONCARGO
        </span>
      </div>

      {isPending && (
        <div style={{ marginTop: '12px', fontSize: '12.5px', color: '#64748B' }}>
          Querying {shippingLine ? shippingLineLabel(shippingLine) : 'the carrier'} live…
        </div>
      )}

      {isError && (
        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBE1E5', border: '1px solid #D1A3AB' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '12.5px', lineHeight: 1.5, color: '#DC2626', flex: 1 }}>
            {error instanceof ApiError ? error.detail.message : 'Live lookup failed.'}
          </span>
        </div>
      )}

      {isEmpty && (
        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBF0D6', border: '1px solid #C7B481' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#B45309" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '12.5px', lineHeight: 1.5, color: '#B45309', flex: 1 }}>
            No data came back for {shippingLine ? shippingLineLabel(shippingLine) : 'this carrier'} — that usually
            means it's the wrong carrier, not that the container has no data. Try another one above.
          </span>
        </div>
      )}

      {data && !isEmpty && (
        <div style={{ marginTop: '12px', display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: '10px 24px' }}>
          {[
            { k: 'Status', v: data.status },
            { k: 'ETA', v: data.etaFinalDestination },
            // Current vessel implies "actively sailing right now" — an empty
            // or gate-out container legitimately has no current vessel, only
            // a last one, confirmed against a real response. Prefer current,
            // fall back to last, rather than silently dropping the field.
            {
              k: data.currentVessel ? 'Current vessel' : 'Last vessel',
              v: data.currentVessel
                ? `${data.currentVessel}${data.currentVoyage ? ` · ${data.currentVoyage}` : ''}`
                : data.lastVessel
                  ? `${data.lastVessel}${data.lastVoyage ? ` · ${data.lastVoyage}` : ''}`
                  : null,
            },
            { k: 'Last / next location', v: data.lastLocation || data.nextLocation ? `${data.lastLocation ?? '—'} → ${data.nextLocation ?? '—'}` : null },
            { k: 'Loading / discharge port', v: data.loadingPort || data.dischargingPort ? `${data.loadingPort ?? '—'} → ${data.dischargingPort ?? '—'}` : null },
            { k: 'Last updated', v: data.lastUpdated },
          ]
            .filter((f) => f.v)
            .map((f) => (
              <div key={f.k}>
                <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '2px' }}>{f.k}</div>
                <div style={{ fontSize: '12.5px', color: '#1E293B' }}>{f.v}</div>
              </div>
            ))}
        </div>
      )}

      {data && !isEmpty && !!shippingLine && (
        <button
          onClick={() => {
            navigate(AppRoutes.liveDetail(shippingLine, req.no));
          }}
          style={{ marginTop: '14px', border: 0, background: 'transparent', padding: 0, font: "600 12px 'Instrument Sans'", color: '#4B686C', display: 'flex', alignItems: 'center', gap: '5px' }}
        >
          View detail &amp; live map
          <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 5l5 5-5 5" />
          </svg>
        </button>
      )}
    </div>
  );
}

export function TrackPage(): React.ReactElement {
  const navigate = useNavigate();
  const [track, setTrack] = useState('');
  // Picking a carrier up front makes a real (non-sample) lookup exact
  // instead of a guess from the 4-letter owner prefix — that guess can be
  // wrong (confirmed live: BMOU's prefix guesses CMA CGM, but a real
  // BMOU-prefixed box can genuinely be MSC's), and JSONCargo doesn't error
  // on a wrong carrier, it just returns an empty record. '' = auto-detect,
  // preserving today's guess-based behavior for anyone who doesn't know
  // (or doesn't care) which carrier a number belongs to.
  const [selectedCarrier, setSelectedCarrier] = useState<JsonCargoShippingLine | ''>('');
  const trackError = useTrackError();
  const trackFix = useTrackFix();
  const reqs = useTrackingReqs();
  const submitTrack = useTrackingStore((s) => s.submitTrack);
  const clearTrackError = useTrackingStore((s) => s.clearTrackError);

  // A container number resolves through the existing sample/live pipeline
  // below unchanged. A bill of lading is a different shape of question
  // entirely — "which containers does this cover?", possibly more than
  // one — so it gets its own mode rather than trying to shoehorn both into
  // one freeform box: there is no reliable way to tell a bare alphanumeric
  // string is a B/L rather than a container or booking number without the
  // user just saying so.
  const [mode, setMode] = useState<SearchMode>('container');
  // No auto-detect option here, unlike the container carrier picker above:
  // JSONCargo's bill-of-lading endpoint requires an exact shipping_line with
  // no fallback if it's wrong, and B/L number formats vary far more across
  // carriers than container owner prefixes do, so guessing would fail far
  // more often than it would help.
  const [bolCarrier, setBolCarrier] = useState<JsonCargoShippingLine | ''>('');
  const [bolNumber, setBolNumber] = useState('');
  const [bolError, setBolError] = useState<string | null>(null);

  const det = detection(track);
  const rawInput = track.trim().toUpperCase().replace(/[\s-]+/g, '');

  const submit = (): void => {
    submitTrack(
      track,
      (containerId) => {
        navigate(AppRoutes.trackingDetail(containerId));
      },
      selectedCarrier || null,
    );
    setTrack('');
  };

  const submitBol = (): void => {
    const trimmed = bolNumber.trim().toUpperCase();
    if (!bolCarrier) {
      setBolError('Pick the carrier this bill of lading was issued by — there is no reliable auto-detect for a bill of lading number.');
      return;
    }
    if (!trimmed) {
      setBolError('Enter a bill of lading number to see the containers on it.');
      return;
    }
    setBolError(null);
    navigate(AppRoutes.billOfLading(bolCarrier, trimmed));
  };

  const submitBtn = useHoverStyle(
    { flex: 'none', height: '46px', padding: '0 22px', borderRadius: '9px', border: 0, background: '#4B686C', color: '#fff', font: "600 14px 'Instrument Sans'", whiteSpace: 'nowrap' },
    { background: '#3A5255' },
  );
  const sampleBtn = useHoverStyle(
    { marginTop: '22px', height: '36px', padding: '0 18px', borderRadius: '18px', border: '1px solid #99C3C3', background: '#F0F4F4', color: '#15803D', font: "600 12.5px 'Instrument Sans'", display: 'inline-flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' },
    { background: '#E1EAEA' },
  );
  const openHistoryBtn = useHoverStyle(
    { border: 0, background: 'transparent', padding: 0, font: "600 12px 'Instrument Sans'", color: '#4B686C', display: 'flex', alignItems: 'center', gap: '5px' },
    { color: '#3A5255' },
  );

  const models: RequestCardModel[] = reqs.slice(0, 8).map((req) => ({
    req,
    container: req.cid ? CONTAINERS.find((c) => c.id === req.cid) || null : null,
  }));

  return (
    <div>
      <div style={{ background: '#FFFFFF', borderBottom: '1px solid #C3D5D6', padding: '62px 24px 54px' }}>
        <div style={{ maxWidth: '860px', margin: '0 auto', textAlign: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', marginBottom: '20px' }}>
            <span style={{ width: '34px', height: '1px', background: '#C3D5D6' }} />
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.18em', color: '#64748B' }}>ON-DEMAND CONTAINER TRACKING</span>
            <span style={{ width: '34px', height: '1px', background: '#C3D5D6' }} />
          </div>
          <h1 style={{ margin: 0, font: "700 41px/1.06 'Instrument Sans'", letterSpacing: '-.04em' }}>
            Track any container.
            <br />
            One number is enough.
          </h1>
          <p style={{ margin: '16px auto 0', maxWidth: '604px', fontSize: '15.5px', lineHeight: 1.55, color: '#64748B' }}>
            {mode === 'container'
              ? 'Paste a container, bill of lading or booking number. Nalsoft pulls milestones from the carrier, the terminal, vessel AIS and rail — and stitches them into one timeline.'
              : 'Enter a bill of lading number and its carrier. Nalsoft lists every container shipped under it, so you can open any one for its live tracking and map.'}
          </p>

          <div style={{ display: 'inline-flex', marginTop: '26px', padding: '3px', borderRadius: '10px', background: '#F5F7F7', border: '1px solid #C3D5D6' }}>
            {(
              [
                { key: 'container', label: 'Container number' },
                { key: 'bol', label: 'Bill of lading' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                onClick={() => {
                  setMode(opt.key);
                  clearTrackError();
                  setBolError(null);
                }}
                style={{
                  height: '32px', padding: '0 16px', borderRadius: '7px', border: 0,
                  background: mode === opt.key ? '#fff' : 'transparent',
                  boxShadow: mode === opt.key ? '0 1px 2px rgba(13,20,26,.08)' : 'none',
                  color: mode === opt.key ? '#1E293B' : '#64748B',
                  font: "600 12.5px 'Instrument Sans'", whiteSpace: 'nowrap',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div style={{ maxWidth: '660px', margin: '18px auto 0' }}>
            {mode === 'container' && (
              <>
                <div
                  style={{
                    display: 'flex', alignItems: 'center', gap: '12px', height: '58px', padding: '0 6px 0 18px',
                    borderRadius: '12px', background: '#fff', border: `1.5px solid ${trackError ? '#D1A3AB' : track ? '#4B686C' : '#C3D5D6'}`,
                    boxShadow: track ? '0 0 0 4px rgba(75,104,108,.14)' : '0 1px 2px rgba(13,20,26,.05)',
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="#94A3B8" strokeWidth={1.7} strokeLinecap="round" style={{ flex: 'none' }}>
                    <circle cx={8.8} cy={8.8} r={5.6} />
                    <path d="M13 13l4 4" />
                  </svg>
                  <select
                    aria-label="Carrier for this search (optional)"
                    value={selectedCarrier}
                    onChange={(e) => {
                      setSelectedCarrier(e.target.value as JsonCargoShippingLine | '');
                    }}
                    title="Pick the real carrier for an exact live lookup, instead of guessing from the number's prefix"
                    style={{
                      flex: 'none', height: '32px', border: 0, borderRight: '1px solid #C3D5D6', outline: 0, background: 'transparent',
                      font: "500 12.5px 'Instrument Sans'", color: selectedCarrier ? '#1E293B' : '#94A3B8', paddingRight: '10px', marginRight: '2px',
                    }}
                  >
                    <option value="">Auto-detect carrier</option>
                    {JSONCARGO_SHIPPING_LINES.map((line) => (
                      <option key={line} value={line}>
                        {shippingLineLabel(line)}
                      </option>
                    ))}
                  </select>
                  <input
                    value={track}
                    onChange={(e) => {
                      setTrack(e.target.value);
                      clearTrackError();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submit();
                    }}
                    placeholder="e.g. MSCU7314020, MEDUSH1240977 or a booking number"
                    style={{ flex: 1, minWidth: 0, height: '100%', border: 0, outline: 0, background: 'transparent', font: "500 15px 'IBM Plex Mono',monospace", letterSpacing: '.02em' }}
                  />
                  {!!det.text && (
                    <span
                      style={{
                        flex: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 10px',
                        borderRadius: '6px', background: det.ok ? '#DEF4E8' : '#FBF0D6', color: det.ok ? '#15803D' : '#B45309',
                        font: "500 11px 'IBM Plex Mono',monospace", whiteSpace: 'nowrap', animation: 'tl-rise .16s ease-out',
                      }}
                    >
                      <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: det.ok ? '#587B7F' : '#C4851A' }} />
                      {det.text}
                    </span>
                  )}
                  <button onClick={submit} style={submitBtn.style} onMouseEnter={submitBtn.onMouseEnter} onMouseLeave={submitBtn.onMouseLeave}>
                    {trackButtonLabel(track)}
                  </button>
                </div>

                {!!trackError && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', marginTop: '11px', padding: '0 4px', textAlign: 'left', animation: 'tl-rise .16s ease-out' }}>
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '2px' }}>
                      <circle cx={10} cy={10} r={7} />
                      <path d="M10 6.6v4M10 13.4h.01" />
                    </svg>
                    <span style={{ fontSize: '12.5px', lineHeight: 1.45, color: '#DC2626', flex: 1 }}>{trackError}</span>
                    {!!trackFix && (
                      <button
                        onClick={() => {
                          setTrack(trackFix);
                          clearTrackError();
                        }}
                        style={{ flex: 'none', height: '26px', padding: '0 11px', borderRadius: '6px', border: '1px solid #99C3C3', background: '#F0F4F4', color: '#15803D', font: "600 11.5px 'IBM Plex Mono',monospace", whiteSpace: 'nowrap' }}
                      >
                        Use {trackFix}
                      </button>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '22px', marginTop: '18px', flexWrap: 'wrap' }}>
                  <QuickAction
                    label="Add tags or reference numbers"
                    icon={
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
                        <circle cx={10} cy={10} r={7} />
                        <path d="M10 7v6M7 10h6" />
                      </svg>
                    }
                  />
                  <QuickAction
                    label="Bulk upload a spreadsheet"
                    icon={
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 3.5h6l4 4v9H5z" />
                        <path d="M10 13V8.5M8 10.5 10 8.5l2 2" />
                      </svg>
                    }
                  />
                  <QuickAction
                    label="Connect a carrier API"
                    icon={
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
                        <path d="M7.5 12.5a3 3 0 0 0 4.2 0l2.4-2.4a3 3 0 0 0-4.2-4.2M12.5 7.5a3 3 0 0 0-4.2 0L5.9 9.9a3 3 0 0 0 4.2 4.2" />
                      </svg>
                    }
                  />
                </div>

                <button
                  onClick={() => {
                    setTrack(SAMPLE_NUMBER);
                    clearTrackError();
                  }}
                  style={sampleBtn.style}
                  onMouseEnter={sampleBtn.onMouseEnter}
                  onMouseLeave={sampleBtn.onMouseLeave}
                >
                  <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round">
                    <path d="M7.5 5.5l7 4.5-7 4.5z" />
                  </svg>
                  Try a sample shipment
                </button>
              </>
            )}

            {mode === 'bol' && (
              <>
                <div
                  style={{
                    display: 'flex', alignItems: 'center', gap: '12px', height: '58px', padding: '0 6px 0 18px',
                    borderRadius: '12px', background: '#fff', border: `1.5px solid ${bolError ? '#D1A3AB' : bolNumber ? '#4B686C' : '#C3D5D6'}`,
                    boxShadow: bolNumber ? '0 0 0 4px rgba(75,104,108,.14)' : '0 1px 2px rgba(13,20,26,.05)',
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="#94A3B8" strokeWidth={1.7} strokeLinecap="round" style={{ flex: 'none' }}>
                    <circle cx={8.8} cy={8.8} r={5.6} />
                    <path d="M13 13l4 4" />
                  </svg>
                  <select
                    aria-label="Carrier for this bill of lading (required)"
                    value={bolCarrier}
                    onChange={(e) => {
                      setBolCarrier(e.target.value as JsonCargoShippingLine | '');
                    }}
                    title="JSONCargo requires the exact carrier for a bill-of-lading lookup — there is no auto-detect"
                    style={{
                      flex: 'none', height: '32px', border: 0, borderRight: '1px solid #C3D5D6', outline: 0, background: 'transparent',
                      font: "500 12.5px 'Instrument Sans'", color: bolCarrier ? '#1E293B' : '#94A3B8', paddingRight: '10px', marginRight: '2px',
                    }}
                  >
                    <option value="">Pick carrier…</option>
                    {JSONCARGO_SHIPPING_LINES.map((line) => (
                      <option key={line} value={line}>
                        {shippingLineLabel(line)}
                      </option>
                    ))}
                  </select>
                  <input
                    value={bolNumber}
                    onChange={(e) => {
                      setBolNumber(e.target.value);
                      setBolError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitBol();
                    }}
                    placeholder="e.g. MEDUSH1240977"
                    style={{ flex: 1, minWidth: 0, height: '100%', border: 0, outline: 0, background: 'transparent', font: "500 15px 'IBM Plex Mono',monospace", letterSpacing: '.02em' }}
                  />
                  <button onClick={submitBol} style={submitBtn.style} onMouseEnter={submitBtn.onMouseEnter} onMouseLeave={submitBtn.onMouseLeave}>
                    List containers
                  </button>
                </div>

                {!!bolError && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', marginTop: '11px', padding: '0 4px', textAlign: 'left', animation: 'tl-rise .16s ease-out' }}>
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '2px' }}>
                      <circle cx={10} cy={10} r={7} />
                      <path d="M10 6.6v4M10 13.4h.01" />
                    </svg>
                    <span style={{ fontSize: '12.5px', lineHeight: 1.45, color: '#DC2626', flex: 1 }}>{bolError}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div style={{ padding: '34px 24px 72px' }}>
        <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.16em', color: '#64748B' }}>YOUR LOOKUPS</span>
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#94A3B8' }}>{reqs.length} lookups</span>
            <span style={{ flex: 1, height: '1px', background: '#C3D5D6' }} />
            <button
              onClick={() => {
                navigate(AppRoutes.history);
              }}
              style={openHistoryBtn.style}
              onMouseEnter={openHistoryBtn.onMouseEnter}
              onMouseLeave={openHistoryBtn.onMouseLeave}
            >
              Open tracking history
              <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 5l5 5-5 5" />
              </svg>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
            {models.map((model) =>
              model.req.state === 'live' ? (
                <LiveRequestCard key={model.req.id} req={model.req} />
              ) : (
                <RequestCard key={model.req.id} model={model} rawInput={rawInput} />
              ),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
