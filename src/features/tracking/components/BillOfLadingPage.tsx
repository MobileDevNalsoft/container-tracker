// Intermediate screen for the "bill of lading" search mode: one B/L can
// cover many containers, so unlike a container-number search (which
// resolves straight to `LiveDetailPage`) this page lists every container
// number JSONCargo returns for the B/L and lets the user pick one to open
// individually. Route: /bol/:shippingLine/:bl.
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { ApiError } from '@/shared/api/api-error';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { useContainersByBillOfLading, useLiveContainer } from '../api/jsoncargo.queries';
import { isEmptyLiveSnapshot } from '../api/jsoncargo.transformers';
import { JSONCARGO_SHIPPING_LINES, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';
import { pretty } from '../domain/format';

function isShippingLine(value: string | undefined): value is JsonCargoShippingLine {
  return !!value && (JSONCARGO_SHIPPING_LINES as readonly string[]).includes(value);
}

/** Each container on a bill of lading gets its own real JSONCargo lookup —
 * the B/L endpoint only ever returns numbers, never status/vessel/ETA, so
 * showing "the container details" per the row means a second live call per
 * container. Same shipping_line the B/L search already resolved, so this
 * doesn't re-guess a carrier the way a bare container-number search would. */
function ContainerRow({ containerNo, shippingLine }: { containerNo: string; shippingLine: JsonCargoShippingLine }): React.ReactElement {
  const navigate = useNavigate();
  const card = { background: '#fff', border: '1px solid #C3D5D6', borderRadius: '10px', padding: '14px 16px' };
  const { data, isPending, isError, error } = useLiveContainer(containerNo, shippingLine, true);
  const isEmpty = !!data && isEmptyLiveSnapshot(data);

  return (
    <div style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '11px', flexWrap: 'wrap' }}>
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#94A3B8" strokeWidth={1.5} style={{ flex: 'none' }}>
          <rect x={3.5} y={6.5} width={13} height={7.5} />
          <path d="M6.5 6.5v7.5M9.5 6.5v7.5M12.5 6.5v7.5" />
        </svg>
        <span style={{ font: "600 14px 'IBM Plex Mono',monospace", letterSpacing: '.04em' }}>{pretty(containerNo)}</span>
        <span style={{ flex: 1 }} />
        {data && !isEmpty && (
          <span style={{ display: 'inline-flex', alignItems: 'center', height: '22px', padding: '0 9px', borderRadius: '5px', font: "600 11px 'Instrument Sans'", background: '#DEF4E8', color: '#15803D', border: '1px solid #95BEA7', whiteSpace: 'nowrap' }}>
            {data.status ?? 'Live'}
          </span>
        )}
      </div>

      {isPending && <div style={{ marginTop: '10px', fontSize: '12.5px', color: '#64748B' }}>Fetching live details…</div>}

      {isError && (
        <div style={{ marginTop: '10px', fontSize: '12.5px', lineHeight: 1.5, color: '#DC2626' }}>
          {error instanceof ApiError ? error.detail.message : 'Live lookup failed for this container.'}
        </div>
      )}

      {isEmpty && (
        <div style={{ marginTop: '10px', fontSize: '12.5px', lineHeight: 1.5, color: '#B45309' }}>
          No live data came back for this container yet.
        </div>
      )}

      {data && !isEmpty && (
        <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: '8px 20px' }}>
          {[
            { k: 'ETA', v: data.etaFinalDestination },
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
          ]
            .filter((f) => f.v)
            .map((f) => (
              <div key={f.k}>
                <div style={{ fontSize: '10.5px', color: '#64748B', marginBottom: '2px' }}>{f.k}</div>
                <div style={{ fontSize: '12.5px', color: '#1E293B' }}>{f.v}</div>
              </div>
            ))}
        </div>
      )}

      <button
        onClick={() => {
          navigate(AppRoutes.liveDetail(shippingLine, containerNo));
        }}
        style={{ marginTop: '12px', border: 0, background: 'transparent', padding: 0, font: "600 12px 'Instrument Sans'", color: '#4B686C', display: 'flex', alignItems: 'center', gap: '5px' }}
      >
        View full detail &amp; live map
        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 5l5 5-5 5" />
        </svg>
      </button>
    </div>
  );
}

export function BillOfLadingPage(): React.ReactElement {
  const routeParams = useParams<{ shippingLine: string; bl: string }>();
  const navigate = useNavigate();

  const bl = routeParams.bl ? decodeURIComponent(routeParams.bl) : '';
  const routeLine = isShippingLine(routeParams.shippingLine) ? routeParams.shippingLine : null;
  const [shippingLine, setShippingLine] = useState<JsonCargoShippingLine | null>(routeLine);

  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '16px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B' },
    { background: '#C3D5D6', color: '#1E293B' },
  );

  const { data, isPending, isError, error } = useContainersByBillOfLading(bl, shippingLine, !!bl && !!shippingLine);

  if (!bl || !routeLine) return <Navigate to={AppRoutes.root} replace />;

  return (
    <div style={{ padding: '20px 24px 70px', maxWidth: '980px', margin: '0 auto' }}>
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

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px', flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, font: "600 22px 'IBM Plex Mono',monospace", letterSpacing: '.04em', color: '#1E293B' }}>{bl}</h1>
        <span style={{ fontSize: '12.5px', color: '#64748B' }}>Carrier:</span>
        <select
          aria-label="Correct the carrier for this bill of lading"
          value={shippingLine ?? ''}
          onChange={(e) => {
            const next = e.target.value as JsonCargoShippingLine;
            setShippingLine(next);
            navigate(AppRoutes.billOfLading(next, bl), { replace: true });
          }}
          style={{ height: '28px', borderRadius: '6px', border: '1px solid #C3D5D6', background: '#F0F4F4', font: "500 12px 'Instrument Sans'", color: '#1E293B', padding: '0 8px' }}
        >
          {JSONCARGO_SHIPPING_LINES.map((line) => (
            <option key={line} value={line}>
              {shippingLineLabel(line)}
              {line === routeLine ? ' (your pick)' : ''}
            </option>
          ))}
        </select>
        <span style={{ display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '4px', background: '#DEF4E8', color: '#15803D', font: "600 10px 'IBM Plex Mono',monospace", letterSpacing: '.05em', whiteSpace: 'nowrap' }}>
          LIVE · JSONCARGO
        </span>
      </div>
      <p style={{ margin: '0 0 22px', fontSize: '13px', color: '#64748B' }}>Bill of lading lookup — each container below shows its own live status; open one for its full detail and map.</p>

      {isPending && <div style={{ fontSize: '13px', color: '#64748B' }}>Looking up containers on this bill of lading…</div>}

      {isError && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBE1E5', border: '1px solid #D1A3AB' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#EF4444" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#DC2626' }}>
            {error instanceof ApiError ? error.detail.message : 'Bill of lading lookup failed.'}
          </span>
        </div>
      )}

      {data && data.containerNumbers.length === 0 && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px', borderRadius: '9px', background: '#FBF0D6', border: '1px solid #C7B481' }}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#B45309" strokeWidth={1.8} strokeLinecap="round" style={{ flex: 'none', marginTop: '1px' }}>
            <circle cx={10} cy={10} r={7} />
            <path d="M10 6.6v4M10 13.4h.01" />
          </svg>
          <span style={{ fontSize: '13px', lineHeight: 1.5, color: '#B45309' }}>
            {shippingLine ? shippingLineLabel(shippingLine) : 'This carrier'} returned no containers for this bill of
            lading — try another carrier above, or double-check the number.
          </span>
        </div>
      )}

      {data && data.containerNumbers.length > 0 && (
        <>
          <div style={{ font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.14em', color: '#64748B', marginBottom: '10px' }}>
            {data.containerNumbers.length} CONTAINER{data.containerNumbers.length > 1 ? 'S' : ''} ON THIS BILL OF LADING
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
            {data.containerNumbers.map((no) => (
              <ContainerRow key={no} containerNo={no} shippingLine={shippingLine!} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
