// The "Track a container" landing screen — the search box (container number
// or bill of lading) and the "Recently tracked" list below it. Every search is
// a live JSONCargo lookup; the list is saved in this browser and also picks up
// containers tracked from the Shipments table (see tracking-store.ts).
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { ApiError } from '@/shared/api/api-error';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { OWNER } from '../domain/constants';
import { checkDigit, pretty } from '../domain/format';
import type { TrackedContainer } from '../domain/types';
import { useTrackError, useTrackFix, useTrackedContainers, useTrackingStore } from '../store/tracking-store';
import { useLiveContainer } from '../api/jsoncargo.queries';
import { isEmptyLiveSnapshot, toTrackedSnapshot } from '../api/jsoncargo.transformers';
import { JSONCARGO_SHIPPING_LINES, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';

type SearchMode = 'container' | 'bol';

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

function isShippingLine(value: string | null): value is JsonCargoShippingLine {
  return !!value && (JSONCARGO_SHIPPING_LINES as readonly string[]).includes(value);
}

/** `30 Sep · 14:15` in this browser's local time — these are the user's own
 * actions, not OTM data, so UTC (what fmtD/fmtT show) would read as wrong. */
function fmtLocal(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getDate())} ${d.toLocaleString('en', { month: 'short' })} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Caps how many live JSONCargo lookups run at once from this page's list.
// Without it, a multi-number search fires every GET the instant it lands —
// which queues behind the browser's per-origin connection limit and, if
// JSONCargo is having a slow moment, turns one bad response into a page-wide
// hang instead of a few queued lookups.
const LIVE_LOOKUP_CONCURRENCY = 3;

const LINK_BTN = { border: 0, background: 'transparent', padding: 0, font: "600 12px 'Instrument Sans'", color: '#4B686C', display: 'flex', alignItems: 'center', gap: '5px' } as const;
const QUIET_BTN = { border: 0, background: 'transparent', padding: 0, font: "500 11.5px 'Instrument Sans'", color: '#64748B' } as const;

/** One recently-tracked container. It shows the last status saved for it, and
 * only calls JSONCargo when asked to — a fresh search, a carrier change, or
 * Refresh — so opening this page never spends quota on its own.
 *
 * The carrier can be a guess from the 4-letter owner prefix, and that guess
 * can be wrong: an ISO 6346 prefix names who registered the box, not who
 * operates it today, and JSONCargo answers a wrong carrier with an empty 200
 * rather than a 404 — so the card lets the user correct it in place. */
function TrackedCard({
  entry,
  fetchEnabled,
  onSettled,
}: {
  entry: TrackedContainer;
  fetchEnabled: boolean;
  onSettled: (no: string) => void;
}): React.ReactElement {
  const navigate = useNavigate();
  const lookupRequested = useTrackingStore((s) => !!s.lookupNos[entry.no]);
  const autoOpen = useTrackingStore((s) => s.autoOpenNo === entry.no);
  const setTrackedCarrier = useTrackingStore((s) => s.setTrackedCarrier);
  const requestLookup = useTrackingStore((s) => s.requestLookup);
  const recordSnapshot = useTrackingStore((s) => s.recordSnapshot);
  const removeTracked = useTrackingStore((s) => s.removeTracked);
  const clearAutoOpen = useTrackingStore((s) => s.clearAutoOpen);

  const line = isShippingLine(entry.shippingLine) ? entry.shippingLine : null;
  const { data, isPending, isError, isSuccess, isFetching, error, refetch, dataUpdatedAt } = useLiveContainer(
    entry.no,
    line,
    lookupRequested && fetchEnabled,
  );
  const looking = lookupRequested && !!line;
  const isEmpty = !!data && isEmptyLiveSnapshot(data);

  // Frees this card's concurrency slot the moment it has an answer.
  useEffect(() => {
    if (isSuccess || isError) onSettled(entry.no);
  }, [isSuccess, isError, onSettled, entry.no]);

  // Keep what came back, and — for a single fresh search — open its live
  // screen straight away, so the user doesn't have to click a second time.
  // autoOpen is cleared first, so returning here with "back" doesn't bounce
  // forward again.
  useEffect(() => {
    if (!data || isEmpty || !line) return;
    recordSnapshot(entry.no, toTrackedSnapshot(data, dataUpdatedAt), line);
    if (autoOpen) {
      clearAutoOpen();
      navigate(AppRoutes.liveDetail(line, entry.no));
    }
  }, [data, isEmpty, line, dataUpdatedAt, autoOpen, recordSnapshot, clearAutoOpen, navigate, entry.no]);

  const shown = data && !isEmpty ? toTrackedSnapshot(data, dataUpdatedAt) : entry.snapshot;
  const fields = shown
    ? [
        { k: 'Status', v: shown.status },
        { k: 'ETA', v: shown.eta },
        { k: 'Vessel', v: shown.vessel },
        shown.nextLocation
          ? { k: 'Last / next location', v: `${shown.lastLocation ?? '—'} → ${shown.nextLocation}` }
          : { k: 'Last location', v: shown.lastLocation },
        { k: 'Carrier last updated', v: shown.lastUpdated },
      ].filter((f) => f.v)
    : [];
  const shipment = entry.shipment;

  return (
    <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '17px 20px 16px', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '11px', flexWrap: 'wrap' }}>
        <span style={{ font: "600 15px 'IBM Plex Mono',monospace", letterSpacing: '.04em' }}>{pretty(entry.no)}</span>
        <span style={{ fontSize: '11.5px', color: '#64748B' }}>Carrier:</span>
        <select
          aria-label={`Correct the carrier for ${entry.no}`}
          value={line ?? ''}
          onChange={(e) => {
            setTrackedCarrier(entry.no, e.target.value);
          }}
          style={{ height: '24px', borderRadius: '5px', border: '1px solid #C3D5D6', background: '#F0F4F4', font: "500 11.5px 'Instrument Sans'", color: '#1E293B', padding: '0 6px' }}
        >
          {!line && <option value="">Pick carrier…</option>}
          {JSONCARGO_SHIPPING_LINES.map((option) => (
            <option key={option} value={option}>
              {shippingLineLabel(option)}
              {option === line ? (entry.lineSource === 'picked' ? ' (your pick)' : ' (guessed)') : ''}
            </option>
          ))}
        </select>
        <span style={{ flex: 1 }} />
        <span style={{ font: "500 10.5px 'IBM Plex Mono',monospace", color: '#94A3B8', whiteSpace: 'nowrap' }}>Tracked {fmtLocal(entry.trackedAt)}</span>
      </div>

      {shipment && (
        <div style={{ marginTop: '7px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12.5px', color: '#64748B' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 7px', borderRadius: '5px', background: '#E1EAEA', font: "600 10.5px 'IBM Plex Mono',monospace", color: '#3A5255', letterSpacing: '.03em' }}>
            {shipment.shipmentNbr}
          </span>
          {[shipment.customerName, shipment.route].filter(Boolean).join(' · ')}
        </div>
      )}

      {!line && (
        <div style={{ marginTop: '12px', fontSize: '12.5px', color: '#B45309' }}>
          The carrier couldn&apos;t be guessed from this number — pick it above to look the container up.
        </div>
      )}

      {looking && isPending && (
        <div style={{ marginTop: '12px', fontSize: '12.5px', color: '#64748B' }}>
          {fetchEnabled ? `Querying ${shippingLineLabel(line)} live…` : 'Waiting for other lookups to finish…'}
        </div>
      )}

      {looking && isError && (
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
            No data came back for {line ? shippingLineLabel(line) : 'this carrier'} — that usually
            means it&apos;s the wrong carrier, not that the container has no data. Try another one above.
          </span>
        </div>
      )}

      {!isEmpty && fields.length > 0 && (
        <div style={{ marginTop: '12px', display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: '10px 24px' }}>
          {fields.map((f) => (
            <div key={f.k}>
              <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '2px' }}>{f.k}</div>
              <div style={{ fontSize: '12.5px', color: '#1E293B' }}>{f.v}</div>
            </div>
          ))}
        </div>
      )}

      {!!line && !looking && !shown && (
        <div style={{ marginTop: '12px', fontSize: '12.5px', color: '#94A3B8', fontStyle: 'italic' }}>
          No status saved yet — refresh, or open live tracking.
        </div>
      )}

      <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', gap: '16px' }}>
        {!!line && (
          <button
            onClick={() => {
              navigate(AppRoutes.liveDetail(line, entry.no));
            }}
            style={LINK_BTN}
          >
            View detail &amp; live map
            <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 5l5 5-5 5" />
            </svg>
          </button>
        )}
        <span style={{ flex: 1 }} />
        {shown && !isEmpty && (
          <span style={{ font: "500 10.5px 'IBM Plex Mono',monospace", color: '#94A3B8' }}>as of {fmtLocal(shown.capturedAt)}</span>
        )}
        {!!line && (
          <button
            aria-label={`Refresh ${entry.no}`}
            disabled={isFetching}
            onClick={() => {
              requestLookup(entry.no);
              void refetch();
            }}
            style={{ ...QUIET_BTN, opacity: isFetching ? 0.6 : 1 }}
          >
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
        <button
          aria-label={`Remove ${entry.no}`}
          onClick={() => {
            removeTracked(entry.no);
          }}
          style={QUIET_BTN}
        >
          Remove
        </button>
      </div>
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
  const tracked = useTrackedContainers();
  const lookupNos = useTrackingStore((s) => s.lookupNos);
  const submitTrack = useTrackingStore((s) => s.submitTrack);
  const clearTrackError = useTrackingStore((s) => s.clearTrackError);

  // Which lookups already have an answer (success or error) — drives the
  // LIVE_LOOKUP_CONCURRENCY gate below. Local to this page: it's a
  // rendering throttle for this mount's request burst, not state worth
  // persisting across navigations.
  const [settledLiveIds, setSettledLiveIds] = useState<ReadonlySet<string>>(() => new Set());
  const markLiveSettled = useCallback((id: string) => {
    setSettledLiveIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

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

  const submit = (): void => {
    submitTrack(track, selectedCarrier || null);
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
  const openHistoryBtn = useHoverStyle(
    { border: 0, background: 'transparent', padding: 0, font: "600 12px 'Instrument Sans'", color: '#4B686C', display: 'flex', alignItems: 'center', gap: '5px' },
    { color: '#3A5255' },
  );

  // Sequential, not a plain .map: a card only gets a lookup slot once earlier
  // cards have either settled or already used up the cap.
  let activeLiveSlots = 0;
  const models = tracked.map((entry) => {
    let fetchEnabled = true;
    if (lookupNos[entry.no] && !settledLiveIds.has(entry.no)) {
      fetchEnabled = activeLiveSlots < LIVE_LOOKUP_CONCURRENCY;
      if (fetchEnabled) activeLiveSlots++;
    }
    return { entry, fetchEnabled };
  });

  return (
    <div>
      <div style={{ background: '#FFFFFF', borderBottom: '1px solid #C3D5D6', padding: '62px 24px 54px' }}>
        <div style={{ maxWidth: '860px', margin: '0 auto', textAlign: 'center' }}>
          <h1 style={{ margin: 0, font: "700 41px/1.06 'Instrument Sans'", letterSpacing: '-.04em' }}>
            Track any container.
            <br />
            One number is enough.
          </h1>
          <div style={{ display: 'inline-flex', marginTop: '26px', padding: '3px', borderRadius: '10px', background: '#F5F7F7', border: '1px solid #C3D5D6' }}>
            {(
              [
                {
                  key: 'container',
                  label: 'Container number',
                  icon: (
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2.5" y="5" width="15" height="10" rx="1.2" />
                      <path d="M2.5 8.3h15M2.5 11.7h15" />
                    </svg>
                  ),
                },
                {
                  key: 'bol',
                  label: 'Bill of lading',
                  icon: (
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5.5 2.5h6l3 3v11.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-13.5a1 1 0 0 1 1-1z" />
                      <path d="M11.5 2.5v3h3" />
                      <path d="M7 11h6M7 14h4" />
                    </svg>
                  ),
                },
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
                  display: 'inline-flex', alignItems: 'center', gap: '7px',
                  height: '32px', padding: '0 16px', borderRadius: '7px', border: 0,
                  background: mode === opt.key ? '#fff' : 'transparent',
                  boxShadow: mode === opt.key ? '0 1px 2px rgba(13,20,26,.08)' : 'none',
                  color: mode === opt.key ? '#1E293B' : '#64748B',
                  font: "600 12.5px 'Instrument Sans'", whiteSpace: 'nowrap',
                }}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>

          <div style={{ maxWidth: '760px', margin: '18px auto 0' }}>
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
                      flex: 'none', maxWidth: '150px', height: '32px', border: 0, borderRight: '1px solid #C3D5D6', outline: 0, background: 'transparent',
                      font: "500 12.5px 'Instrument Sans'", color: selectedCarrier ? '#1E293B' : '#94A3B8', paddingRight: '10px', marginRight: '10px',
                      textOverflow: 'ellipsis',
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
                    placeholder="e.g. MSCU3486464, MEDU6324205"
                    style={{
                      flex: '1 1 200px', minWidth: '160px', height: '100%', border: 0, outline: 0,
                      background: 'transparent', font: "500 15px 'IBM Plex Mono',monospace", letterSpacing: '.02em',
                    }}
                  />
                  {!!det.text && (
                    <span
                      style={{
                        flex: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 10px',
                        borderRadius: '6px', background: det.ok ? '#DEF4E8' : '#FBF0D6', color: det.ok ? '#15803D' : '#B45309',
                        font: "500 11px 'IBM Plex Mono',monospace", whiteSpace: 'nowrap', animation: 'tl-rise .16s ease-out',
                      }}
                    >
                      <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: det.ok ? '#587B7F' : '#C4851A', flex: 'none' }} />
                      {det.text}
                    </span>
                  )}
                  <button
                    onClick={submit}
                    style={{ ...submitBtn.style, flex: 'none' }}
                    onMouseEnter={submitBtn.onMouseEnter}
                    onMouseLeave={submitBtn.onMouseLeave}
                  >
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
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.16em', color: '#64748B' }}>RECENTLY TRACKED</span>
            <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#94A3B8' }}>
              {tracked.length} {tracked.length === 1 ? 'container' : 'containers'}
            </span>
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

          {models.length === 0 ? (
            <div style={{ padding: '34px 20px', borderRadius: '12px', border: '1px dashed #C3D5D6', background: '#fff', textAlign: 'center', fontSize: '13px', lineHeight: 1.6, color: '#64748B' }}>
              No containers tracked yet. Search for one above, or press Track on a shipment in Shipments —
              <br />
              they&apos;ll be listed here, newest first, with their last known status.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
              {models.map((model) => (
                <TrackedCard key={model.entry.no} entry={model.entry} fetchEnabled={model.fetchEnabled} onSettled={markLiveSettled} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
