// Full detail view for a container tracked live via JSONCargo, including a
// map centered on the real vessel position — resolved by chaining the
// container's vessel NAME through the Vessel Finder API (name -> IMO) and
// the Basic Vessel Tracking API (IMO -> lat/lon), since the container
// endpoint itself returns no coordinates. Distinct from `DetailPage`
// (`/tracking/:id`): that page renders the sample dataset's invented
// 17-milestone lifecycle, which has no equivalent here — this page shows
// only what the live API actually returned.
import { useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { ApiError } from '@/shared/api/api-error';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { useLiveContainer, useNearbyPorts, usePortByName, useVesselPositionByName } from '../api/jsoncargo.queries';
import { isEmptyLiveSnapshot } from '../api/jsoncargo.transformers';
import type { NearbyPort } from '../api/jsoncargo.transformers';
import { JSONCARGO_SHIPPING_LINES, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';
import { pretty } from '../domain/format';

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
}): string {
  const q = new URLSearchParams();
  q.set('lat', String(params.lat));
  q.set('lon', String(params.lon));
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

const FIELD_LABEL_STYLE = { fontSize: '11px', color: '#7A6E52', marginBottom: '3px' } as const;
const FIELD_VALUE_STYLE = { fontSize: '13px', color: '#33414A' } as const;

export function LiveDetailPage(): React.ReactElement {
  const routeParams = useParams<{ shippingLine: string; no: string }>();
  const navigate = useNavigate();

  const no = routeParams.no ? decodeURIComponent(routeParams.no) : '';
  const routeLine = isShippingLine(routeParams.shippingLine) ? routeParams.shippingLine : null;
  const [shippingLine, setShippingLine] = useState<JsonCargoShippingLine | null>(routeLine);

  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '16px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#8C7F60' },
    { background: '#E3D0A5', color: '#33414A' },
  );

  const { data, isPending, isError, error } = useLiveContainer(no, shippingLine, !!no && !!shippingLine);
  const isEmpty = !!data && isEmptyLiveSnapshot(data);
  const vesselName = useMemo(() => (data ? data.currentVessel || data.lastVessel : null), [data]);
  const vesselQuery = useVesselPositionByName(vesselName, !!vesselName && !isEmpty);
  const resolvedPosition = vesselQuery.data?.position ?? null;
  const portsQuery = useNearbyPorts(resolvedPosition?.lat ?? null, resolvedPosition?.lon ?? null, !!resolvedPosition);

  // Container endpoint gives NAMES only ("Aliaga, TR"); resolve each to real
  // coordinates for the route line and port markers. `shippedFrom`/`shippedTo`
  // are preferred over `loadingPort`/`dischargingPort` when both exist — the
  // former is the actual origin/destination city, the latter can be an
  // intermediate transshipment port.
  const originName = data ? data.shippedFrom || data.loadingPort : null;
  const destName = data ? data.shippedTo || data.dischargingPort : null;
  const originQuery = usePortByName(originName, !!originName && !isEmpty);
  const destQuery = usePortByName(destName, !!destName && !isEmpty);

  if (!no || !routeLine) return <Navigate to={AppRoutes.root} replace />;

  const fields: Array<{ k: string; v: string | null }> = data
    ? [
        { k: 'Status', v: data.status },
        { k: 'Bill of lading', v: data.billOfLading },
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
          navigate(AppRoutes.root);
        }}
        style={backBtn.style}
        onMouseEnter={backBtn.onMouseEnter}
        onMouseLeave={backBtn.onMouseLeave}
      >
        <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5l-5 5 5 5" />
        </svg>
        Track a container
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, font: "600 24px 'IBM Plex Mono',monospace", letterSpacing: '.04em', color: '#33414A' }}>{pretty(no)}</h1>
        <span style={{ fontSize: '12.5px', color: '#8C7F60' }}>Carrier:</span>
        <select
          value={shippingLine ?? ''}
          onChange={(e) => {
            const next = e.target.value as JsonCargoShippingLine;
            setShippingLine(next);
            navigate(AppRoutes.liveDetail(next, no), { replace: true });
          }}
          style={{ height: '28px', borderRadius: '6px', border: '1px solid #D6C08F', background: '#F7EFDD', font: "500 12px 'Instrument Sans'", color: '#33414A', padding: '0 8px' }}
        >
          {JSONCARGO_SHIPPING_LINES.map((line) => (
            <option key={line} value={line}>
              {shippingLineLabel(line)}
              {line === routeLine ? ' (guessed)' : ''}
            </option>
          ))}
        </select>
        <span style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '4px', background: '#E6F1EE', color: '#316F64', font: "600 10px 'IBM Plex Mono',monospace", letterSpacing: '.05em', whiteSpace: 'nowrap' }}>
          LIVE · JSONCARGO
        </span>
      </div>

      {isPending && <div style={{ fontSize: '13px', color: '#7A6E52' }}>Querying {shippingLine ? shippingLineLabel(shippingLine) : 'the carrier'} live…</div>}

      {isError && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBEAE7', border: '1px solid #F0C9C2', marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#C4372A" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#A82C1F' }}>{error instanceof ApiError ? error.detail.message : 'Live lookup failed.'}</span>
        </div>
      )}

      {isEmpty && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FDF3E4', border: '1px solid #EFDCBA', marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#8A5A10" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#8A5A10' }}>
            No data came back for {shippingLine ? shippingLineLabel(shippingLine) : 'this carrier'} — try another carrier above.
          </span>
        </div>
      )}

      {data && !isEmpty && (
        <>
          <div style={{ background: '#fff', border: '1px solid #DFCBA0', borderRadius: '12px', padding: '18px 20px', boxShadow: '0 1px 2px rgba(13,20,26,.04)', marginBottom: '18px' }}>
            <div style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.1em', textTransform: 'uppercase', color: '#7A6E52', marginBottom: '16px' }}>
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

          <div style={{ background: '#262F35', border: '1px solid #DFCBA0', borderRadius: '12px', overflow: 'hidden', height: '620px', display: 'flex', flexDirection: 'column' }}>
            {!vesselName && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#7A8B97' }}>
                No vessel reported for this container yet — nothing to plot.
              </div>
            )}
            {vesselName && vesselQuery.isPending && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', font: "500 13px 'Instrument Sans'", color: '#7A8B97' }}>
                Resolving {vesselName}'s position…
              </div>
            )}
            {vesselName && vesselQuery.isError && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#E0BC85' }}>
                {vesselQuery.error instanceof ApiError ? vesselQuery.error.detail.message : 'Vessel position lookup failed.'}
              </div>
            )}
            {vesselName && vesselQuery.isSuccess && !vesselQuery.data && (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center', font: "500 13px 'Instrument Sans'", color: '#7A8B97' }}>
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
                  <div style={{ padding: '8px 14px', font: "500 10.5px 'Instrument Sans'", color: '#7A8B97', borderTop: '1px solid rgba(255,255,255,.08)' }}>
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
