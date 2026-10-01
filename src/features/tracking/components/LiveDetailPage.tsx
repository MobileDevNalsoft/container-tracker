// Full detail view for a container tracked live via JSONCargo, including a
// map centered on the real vessel position — resolved by chaining the
// container's vessel NAME through the Vessel Finder API (name -> IMO) and
// the Basic Vessel Tracking API (IMO -> lat/lon), since the container
// endpoint itself returns no coordinates. Distinct from `DetailPage`
// (`/tracking/:id`): that page renders the sample dataset's invented
// 17-milestone lifecycle, which has no equivalent here — this page shows
// only what the live API actually returned.
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { AppRoutes, backLinkFrom } from '@/shared/navigation/routes';
import { ApiError } from '@/shared/api/api-error';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { useLiveContainer, useNearbyPorts, usePortByName, useVesselPositionByName } from '../api/jsoncargo.queries';
import { isEmptyLiveSnapshot, toTrackedSnapshot } from '../api/jsoncargo.transformers';
import type { NearbyPort } from '../api/jsoncargo.transformers';
import { JSONCARGO_SHIPPING_LINES, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';
import { pretty } from '../domain/format';
import { useStartDoorToDoorTracking } from '../api/otm-shipments.queries';
import type { TrackingJob } from '../api/otm-shipments.transformers';
import { useTrackingStore } from '../store/tracking-store';
import { startTrackingFrom } from './live-detail-nav';

function isShippingLine(value: string | undefined): value is JsonCargoShippingLine {
  return !!value && (JSONCARGO_SHIPPING_LINES as readonly string[]).includes(value);
}

function buildMapSrc(params: {
  lat: number;
  lon: number;
  name?: string | null;
  heading?: number | null;
  speed?: number | null;
  course?: number | null;
  destination?: string | null;
  eta?: string | null;
  places?: NearbyPort[];
  origin?: NearbyPort | null;
  dest?: NearbyPort | null;
  /** The point is a container sitting at a port, not a vessel under way. */
  atPort?: { status: string | null; locationName: string; at: string | null } | null;
}): string {
  const q = new URLSearchParams();
  q.set('lat', String(params.lat));
  q.set('lon', String(params.lon));
  if (params.atPort) {
    q.set('atPort', '1');
    if (params.atPort.status) q.set('status', params.atPort.status);
    q.set('locationName', params.atPort.locationName);
    if (params.atPort.at) q.set('statusTime', params.atPort.at);
  }
  if (params.name) q.set('name', params.name);
  if (params.heading != null) q.set('heading', String(params.heading));
  if (params.speed != null) q.set('speed', String(params.speed));
  if (params.course != null) q.set('course', String(params.course));
  if (params.destination) q.set('destination', params.destination);
  if (params.eta) q.set('eta', params.eta);
  // [name, lat, lon] tuples rather than full objects — keeps the URL short,
  // and the map only ever needs these three fields to plot a label.
  if (params.places?.length) {
    q.set('places', JSON.stringify(params.places.map((p) => [p.name, p.lat, p.lon])));
  }
  if (params.origin) {
    q.set('originName', params.origin.name);
    q.set('originLat', String(params.origin.lat));
    q.set('originLon', String(params.origin.lon));
    if (params.origin.unlocode) q.set('originCode', params.origin.unlocode);
  }
  if (params.dest) {
    q.set('destName', params.dest.name);
    q.set('destLat', String(params.dest.lat));
    q.set('destLon', String(params.dest.lon));
    if (params.dest.unlocode) q.set('destCode', params.dest.unlocode);
  }
  return `/voyage-map.html?${q.toString()}`;
}

const FIELD_LABEL_STYLE = { fontSize: '11px', color: '#64748B', marginBottom: '3px' } as const;
const FIELD_VALUE_STYLE = { fontSize: '13px', color: '#1E293B' } as const;

function trackingJobMessage(job: TrackingJob): string {
  if (job.alreadyRunning) {
    return `Already sending hourly OTM updates for ${job.shipmentNbr} (${job.runsDone} of ${job.runsTotal} sent)`;
  }
  if (job.carrierChanged) {
    return `Hourly OTM tracking restarted for ${job.shipmentNbr} with ${job.shippingLine?.replace(/_/g, ' ') ?? 'the new carrier'}: ${job.runsTotal} updates over 24 hours`;
  }
  return `Hourly OTM tracking started for ${job.shipmentNbr}: ${job.runsTotal} updates over 24 hours`;
}

export function LiveDetailPage(): React.ReactElement {
  const routeParams = useParams<{ shippingLine: string; no: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Set when a screen like Shipments opened this one and wants back to
  // return there; without it, back goes to Track as it always has.
  const backLink = backLinkFrom(location.state);

  const no = routeParams.no ? decodeURIComponent(routeParams.no) : '';
  const routeLine = isShippingLine(routeParams.shippingLine) ? routeParams.shippingLine : null;
  const [shippingLine, setShippingLine] = useState<JsonCargoShippingLine | null>(routeLine);

  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '16px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B' },
    { background: '#C3D5D6', color: '#1E293B' },
  );

  const { data, isPending, isError, error, dataUpdatedAt } = useLiveContainer(no, shippingLine, !!no && !!shippingLine);
  const isEmpty = !!data && isEmptyLiveSnapshot(data);

  // Saves this lookup onto the container's "Recently tracked" card (a no-op
  // for a container that isn't on the list), with the carrier that actually
  // answered — so a correction made here sticks on the card too.
  const recordSnapshot = useTrackingStore((s) => s.recordSnapshot);
  useEffect(() => {
    if (data && !isEmpty && shippingLine) recordSnapshot(no, toTrackedSnapshot(data, dataUpdatedAt), shippingLine);
  }, [data, isEmpty, shippingLine, dataUpdatedAt, no, recordSnapshot]);

  // Hourly OTM tracking for a door-to-door shipment starts HERE, not on the
  // Track press that opened this screen: only once JSONCargo has answered with
  // real data, so the job gets a carrier that is known to work. Correcting the
  // carrier above sends it again with the new one, and the server restarts the
  // job with it. The ref (not state) stops StrictMode's double effect run, or
  // any re-render, from sending the same request twice.
  const trackingShipmentNbr = startTrackingFrom(location.state);
  const flash = useTrackingStore((s) => s.flash);
  const { mutate: startTrackingJob } = useStartDoorToDoorTracking({
    onSuccess: (job) => {
      flash(trackingJobMessage(job));
    },
    onError: (err) => {
      flash(`Couldn't start hourly OTM tracking: ${err instanceof ApiError ? err.detail.message : 'unexpected error'}`);
    },
  });
  const trackingRequestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!trackingShipmentNbr || !data || isEmpty || !shippingLine) return;
    const key = `${trackingShipmentNbr}|${shippingLine}`;
    if (trackingRequestedFor.current === key) return;
    trackingRequestedFor.current = key;
    startTrackingJob({ shipmentNbr: trackingShipmentNbr, containerNbr: no, shippingLine });
  }, [trackingShipmentNbr, data, isEmpty, shippingLine, no, startTrackingJob]);
  // Only a CURRENT vessel's position is the container's. Once the box is off
  // the ship JSONCargo keeps just the last vessel, which sails on without it —
  // confirmed live: FFAU4917990 "Discharged from Vessel" at Jeddah while its
  // last vessel, CMA CGM CENDRILLON, was already off Oman. Plotting that ship
  // showed a delivered container as still at sea, with an overdue ETA.
  const vesselName = data && !isEmpty ? data.currentVessel : null;
  const vesselQuery = useVesselPositionByName(vesselName, !!vesselName);
  const resolvedPosition = vesselQuery.data?.position ?? null;

  // Not aboard: the container is where it was last reported — a port or
  // terminal — so that is what the map shows.
  const atPortName = data && !isEmpty && !data.currentVessel ? data.lastLocation : null;
  const atPortQuery = usePortByName(atPortName, !!atPortName);
  const atPortPlace = atPortName ? (atPortQuery.data ?? null) : null;

  const mapPoint = resolvedPosition ?? atPortPlace;
  const portsQuery = useNearbyPorts(mapPoint?.lat ?? null, mapPoint?.lon ?? null, !!mapPoint);

  // Container endpoint gives NAMES only ("Aliaga, TR"); resolve each to real
  // coordinates for the route line and port markers. `shippedFrom`/`shippedTo`
  // are preferred over `loadingPort`/`dischargingPort` when both exist — the
  // former is the actual origin/destination city, the latter can be an
  // intermediate transshipment port. But `shippedFrom`/`shippedTo` can also
  // name an inland ICD (e.g. "PALWAL, HR" — nowhere near the coast) that Port
  // Finder has no record of, while `loadingPort`/`dischargingPort` is a real
  // sea port; when the preferred name resolves to zero matches, fall back to
  // the port name instead of silently dropping the origin/destination from
  // the map.
  const originName = data ? data.shippedFrom || data.loadingPort : null;
  const destName = data ? data.shippedTo || data.dischargingPort : null;
  const originFallbackName = data?.loadingPort && data.loadingPort !== originName ? data.loadingPort : null;
  const destFallbackName = data?.dischargingPort && data.dischargingPort !== destName ? data.dischargingPort : null;

  const originPrimaryQuery = usePortByName(originName, !!originName && !isEmpty);
  const originFallbackQuery = usePortByName(
    originFallbackName,
    !!originFallbackName && !isEmpty && originPrimaryQuery.isSuccess && !originPrimaryQuery.data,
  );
  const originQuery = originPrimaryQuery.data ? originPrimaryQuery : originFallbackQuery;

  const destPrimaryQuery = usePortByName(destName, !!destName && !isEmpty);
  const destFallbackQuery = usePortByName(
    destFallbackName,
    !!destFallbackName && !isEmpty && destPrimaryQuery.isSuccess && !destPrimaryQuery.data,
  );
  const destQuery = destPrimaryQuery.data ? destPrimaryQuery : destFallbackQuery;

  if (!no || !routeLine) return <Navigate to={AppRoutes.root} replace />;

  const fields: Array<{ k: string; v: string | null }> = data
    ? [
        { k: 'Status', v: data.status },
        { k: 'ETA final destination', v: data.etaFinalDestination },
        { k: 'ATD origin', v: data.atdOrigin },
        { k: 'Loading port', v: data.loadingPort },
        { k: 'Discharging port', v: data.dischargingPort },
        { k: 'Shipped from', v: data.shippedFrom },
        { k: 'Shipped to', v: data.shippedTo },
        { k: 'Last location', v: data.lastLocation },
        { k: 'Next location', v: data.nextLocation },
        { k: 'Current vessel', v: data.currentVessel ? `${data.currentVessel}${data.currentVoyage ? ` · ${data.currentVoyage}` : ''}` : null },
        { k: 'Last vessel', v: data.lastVessel ? `${data.lastVessel}${data.lastVoyage ? ` · ${data.lastVoyage}` : ''}` : null },
        { k: 'Customs clearance', v: data.customsClearance },
        { k: 'Last updated', v: data.lastUpdated },
      ]
    : [];

  return (
    <div style={{ padding: '20px 24px 70px', maxWidth: '1480px' }}>
      <button
        onClick={() => {
          navigate(backLink?.backTo ?? AppRoutes.root);
        }}
        style={backBtn.style}
        onMouseEnter={backBtn.onMouseEnter}
        onMouseLeave={backBtn.onMouseLeave}
      >
        <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5l-5 5 5 5" />
        </svg>
        {backLink?.backLabel ?? 'Track a container'}
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, font: "600 24px 'IBM Plex Mono',monospace", letterSpacing: '.04em', color: '#1E293B' }}>{pretty(no)}</h1>
        <span style={{ fontSize: '12.5px', color: '#64748B' }}>Carrier:</span>
        <select
          value={shippingLine ?? ''}
          onChange={(e) => {
            const next = e.target.value as JsonCargoShippingLine;
            setShippingLine(next);
            navigate(AppRoutes.liveDetail(next, no), { replace: true, state: location.state });
          }}
          style={{ height: '28px', borderRadius: '6px', border: '1px solid #C3D5D6', background: '#F0F4F4', font: "500 12px 'Instrument Sans'", color: '#1E293B', padding: '0 8px' }}
        >
          {JSONCARGO_SHIPPING_LINES.map((line) => (
            <option key={line} value={line}>
              {shippingLineLabel(line)}
              {line === routeLine ? ' (guessed)' : ''}
            </option>
          ))}
        </select>
        <span style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '4px', background: '#DEF4E8', color: '#15803D', font: "600 10px 'IBM Plex Mono',monospace", letterSpacing: '.05em', whiteSpace: 'nowrap' }}>
          LIVE · JSONCARGO
        </span>
      </div>

      {isPending && <div style={{ fontSize: '13px', color: '#64748B' }}>Querying {shippingLine ? shippingLineLabel(shippingLine) : 'the carrier'} live…</div>}

      {isError && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBE1E5', border: '1px solid #D1A3AB', marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#DC2626' }}>{error instanceof ApiError ? error.detail.message : 'Live lookup failed.'}</span>
        </div>
      )}

      {isEmpty && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBF0D6', border: '1px solid #C7B481', marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#B45309" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#B45309' }}>
            No data came back for {shippingLine ? shippingLineLabel(shippingLine) : 'this carrier'} — try another carrier above.
          </span>
        </div>
      )}

      {data && !isEmpty && (
        <>
          <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', padding: '18px 20px', boxShadow: '0 1px 2px rgba(13,20,26,.04)', marginBottom: '18px' }}>
            <div style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.1em', textTransform: 'uppercase', color: '#64748B', marginBottom: '16px' }}>
              Reported by {shippingLine ? shippingLineLabel(shippingLine) : 'carrier'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '14px 24px' }}>
              {fields
                .filter((f) => f.v)
                .map((f) => (
                  <div key={f.k}>
                    <div style={FIELD_LABEL_STYLE}>{f.k}</div>
                    <div style={FIELD_VALUE_STYLE}>{f.v}</div>
                  </div>
                ))}
            </div>
          </div>

          <div style={{ background: '#1E2D2F', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', height: '620px', display: 'flex', flexDirection: 'column' }}>
            {!vesselName && !atPortName && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#99C3C3' }}>
                No vessel reported for this container yet — nothing to plot.
              </div>
            )}
            {atPortName && atPortQuery.isPending && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', font: "500 13px 'Instrument Sans'", color: '#99C3C3' }}>
                Locating {atPortName}…
              </div>
            )}
            {atPortName && atPortQuery.isError && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#F2BD7A' }}>
                {atPortQuery.error instanceof ApiError ? atPortQuery.error.detail.message : 'Port lookup failed.'}
              </div>
            )}
            {atPortName && atPortQuery.isSuccess && !atPortPlace && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#99C3C3' }}>
                Not aboard a vessel — last reported at {atPortName}, which couldn&apos;t be found on the map.
              </div>
            )}
            {atPortPlace && data && (
              <iframe
                title="Container location"
                src={buildMapSrc({
                  lat: atPortPlace.lat,
                  lon: atPortPlace.lon,
                  name: pretty(no),
                  places: portsQuery.data,
                  origin: originQuery.data,
                  dest: destQuery.data,
                  atPort: {
                    status: data.status,
                    locationName: [data.lastLocation, data.lastLocationTerminal].filter(Boolean).join(' · '),
                    at: data.lastLocationAt,
                  },
                })}
                style={{ width: '100%', flex: 1, border: 0, display: 'block' }}
              />
            )}
            {vesselName && vesselQuery.isPending && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', font: "500 13px 'Instrument Sans'", color: '#99C3C3' }}>
                Resolving {vesselName}'s position…
              </div>
            )}
            {vesselName && vesselQuery.isError && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#F2BD7A' }}>
                {vesselQuery.error instanceof ApiError ? vesselQuery.error.detail.message : 'Vessel position lookup failed.'}
              </div>
            )}
            {vesselName && vesselQuery.isSuccess && !vesselQuery.data && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#99C3C3' }}>
                Couldn't find a live AIS position for {vesselName}.
              </div>
            )}
            {resolvedPosition && (
              <>
                <iframe
                  title="Live vessel position"
                  src={buildMapSrc({
                    lat: resolvedPosition.lat,
                    lon: resolvedPosition.lon,
                    name: resolvedPosition.name ?? vesselName,
                    heading: resolvedPosition.heading ?? resolvedPosition.course,
                    speed: resolvedPosition.speed,
                    course: resolvedPosition.course,
                    destination: resolvedPosition.destination,
                    eta: resolvedPosition.etaUtc,
                    // Ports resolve via a separate, slightly later query;
                    // when they arrive this changes the iframe's `src`,
                    // which the browser reloads on its own — no extra
                    // wiring needed to pick up the newly-available places.
                    places: portsQuery.data,
                    origin: originQuery.data,
                    dest: destQuery.data,
                  })}
                  style={{ width: '100%', flex: 1, border: 0, display: 'block' }}
                />
                {vesselQuery.data && vesselQuery.data.matchCount > 1 && (
                  <div style={{ padding: '8px 14px', font: "500 10.5px 'Instrument Sans'", color: '#99C3C3', borderTop: '1px solid rgba(255,255,255,.08)' }}>
                    Approximate — {vesselQuery.data.matchCount} vessels matched the name "{vesselName}"; showing the
                    first.
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
