// The "Shipments" register — door-to-door shipments from OTM, fetched through
// the ORDS endpoint getDoorToDoorShipments (db/XX_OTM_GET_DOOR_TO_DOOR_
// SHIPMENTS.sql). One row per shipment, with its container, customer, route,
// schedule, cargo, truck and status alongside. Each row ends in a Track action
// that opens the live tracking screen (LiveDetailPage), which queries
// JSONCargo with that container number, and — in the background — starts the
// shipment's hourly OTM tracking job (POST startDoorToDoorTracking,
// db/XX_OTM_START_D2D_TRACKING.sql).
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '@/shared/api/api-error';
import { AppRoutes } from '@/shared/navigation/routes';
import type { BackLinkState } from '@/shared/navigation/routes';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { shippingLineForCarrierName, shippingLineLabel } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';
import { useDoorToDoorShipments, useStartDoorToDoorTracking } from '../api/otm-shipments.queries';
import type { Measure, OtmShipment, TrackingJob } from '../api/otm-shipments.transformers';
import { CARRIERS, DAY, SEV, STATUS } from '../domain/constants';
import { fmtD, fmtT, pretty } from '../domain/format';
import { useTrackingStore } from '../store/tracking-store';

interface Tone {
  bg: string;
  fg: string;
  bd: string;
}

interface ShipmentRow {
  s: OtmShipment;
  badge: { label: string; bg: string; fg: string };
  containerSub: string;
  voyage: string | null;
  status: { label: string; tone: Tone };
  eventLine: string | null;
  cargoMain: string | null;
  cargoSub: string | null;
  scheduleMain: string | null;
  scheduleSub: string | null;
  haystack: string;
}

const TRIP_STATUS: Record<string, { label: string; tone: Tone }> = {
  TRIP_NOT_STARTED: { label: 'Not started', tone: STATUS.Booked! },
  TRIP_STARTED: { label: 'In progress', tone: STATUS['On water']! },
  TRIP_COMPLETED: { label: 'Completed', tone: STATUS.Delivered! },
  TRIP_CANCELLED: { label: 'Cancelled', tone: SEV.critical },
};

function humanize(code: string): string {
  const words = code.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function tripStatusOf(raw: string | null): { label: string; tone: Tone } {
  if (!raw) return { label: 'Unknown', tone: STATUS['At origin']! };
  const code = raw.toUpperCase().replace(/^NAQLEEN\./, '');
  return TRIP_STATUS[code] ?? { label: humanize(code.replace(/^TRIP_/, '')), tone: STATUS['At origin']! };
}

/** Badge in the carrier's brand colours when the guessed line is one this
 * app already knows, else a neutral chip with the container's owner prefix. */
function carrierBadge(line: JsonCargoShippingLine | null, containerNbr: string | null): ShipmentRow['badge'] {
  const known = line ? Object.entries(CARRIERS).find(([, c]) => shippingLineForCarrierName(c.name) === line) : undefined;
  if (known) {
    const [code, carrier] = known;
    return { label: code === 'MAEU' ? 'MSK' : code.slice(0, 4), bg: carrier.bg, fg: carrier.fg };
  }
  return { label: containerNbr?.slice(0, 4) ?? '—', bg: '#E1EAEA', fg: '#64748B' };
}

function fmtMeasure(m: Measure): string {
  return `${m.value.toLocaleString('en-US', { maximumFractionDigits: 3 })}${m.unit ? ` ${m.unit}` : ''}`;
}

function daysAway(ms: number, now: number): number {
  return Math.ceil((ms - now) / DAY);
}

function scheduleSub(start: number | null, end: number | null, now: number): string | null {
  if (start !== null && start > now) return `starts in ${daysAway(start, now)}d`;
  if (end !== null && end > now) return `ends in ${daysAway(end, now)}d`;
  if (end !== null) return 'ended';
  return null;
}

function buildRow(s: OtmShipment, now: number): ShipmentRow {
  const status = tripStatusOf(s.tripStatus);
  const carrierLabel = s.shippingLine ? shippingLineLabel(s.shippingLine) : null;
  // DEFAULT is OTM's placeholder packaged item, not a description of cargo.
  const item = s.packagedItem && s.packagedItem.toUpperCase() !== 'DEFAULT' ? s.packagedItem : null;
  const packages = s.packageCount !== null ? `${s.packageCount} ${s.packageCount === 1 ? 'package' : 'packages'}` : null;
  const measures = [s.weight, s.volume].filter((m): m is Measure => m !== null).map(fmtMeasure);
  const dates = [s.startTime, s.endTime].map((t) => (t === null ? '—' : fmtD(t)));

  return {
    s,
    badge: carrierBadge(s.shippingLine, s.containerNbr),
    containerSub: [s.containerType, carrierLabel ?? 'carrier unknown'].filter(Boolean).join(' · '),
    voyage: [s.linerName && `Liner ${s.linerName}`, s.voyageNbr && `Voy ${s.voyageNbr}`].filter(Boolean).join(' · ') || null,
    status,
    eventLine: s.latestEvent
      ? `${humanize(s.latestEvent.type)}${s.latestEvent.at !== null ? ` · ${fmtD(s.latestEvent.at)} ${fmtT(s.latestEvent.at)}` : ''}`
      : null,
    cargoMain: [packages, item].filter(Boolean).join(' · ') || null,
    cargoSub: measures.join(' · ') || null,
    scheduleMain: s.startTime === null && s.endTime === null ? null : `${dates[0]} → ${dates[1]}`,
    scheduleSub: scheduleSub(s.startTime, s.endTime, now),
    haystack: [
      s.shipmentNbr, s.bookingNbr, s.containerNbr, s.customerName, s.serviceProvider, s.linerName,
      s.voyageNbr, s.sourceLocation, s.destLocation, s.truckNbr, s.driverName, status.label,
    ]
      .filter(Boolean)
      .join(' ')
      .toUpperCase(),
  };
}

const BACK_TO_SHIPMENTS: BackLinkState = { backTo: AppRoutes.shipments, backLabel: 'Shipments' };

// Fixed widths for every column whose content has a known shape; the
// customer column, the longest free text, takes whatever is left.
const COLS: Array<{ label: string; width?: string; align?: 'right' }> = [
  { label: 'Shipment', width: '152px' },
  { label: 'Container', width: '190px' },
  { label: 'Customer' },
  { label: 'Route', width: '146px' },
  { label: 'Start → End', width: '132px' },
  { label: 'Cargo', width: '158px' },
  { label: 'Truck / Driver', width: '128px' },
  { label: 'Status', width: '150px' },
  { label: 'Action', width: '126px', align: 'right' },
];

const TH: CSSProperties = {
  height: '36px', padding: '0 14px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4',
  font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.1em', textTransform: 'uppercase', color: '#64748B', whiteSpace: 'nowrap',
};
const TD: CSSProperties = { padding: '12px 14px', borderBottom: '1px solid #E1EAEA', verticalAlign: 'middle' };
const SUB: CSSProperties = { marginTop: '3px', fontSize: '10.5px', color: '#64748B' };
const ELLIPSIS: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const MONO: CSSProperties = { font: "500 11.5px 'IBM Plex Mono',monospace", color: '#1E293B', letterSpacing: '.01em' };
const MUTED: CSSProperties = { fontSize: '11.5px', color: '#94A3B8', fontStyle: 'italic' };

const TRACK_BTN: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', height: '30px', padding: '0 13px', borderRadius: '8px', border: 0,
  background: '#4B686C', color: '#fff', font: "600 12px 'Instrument Sans'", whiteSpace: 'nowrap',
};

const TARGET_ICON = (
  <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
    <circle cx={10} cy={10} r={5.5} />
    <circle cx={10} cy={10} r={1.4} fill="currentColor" stroke="none" />
    <path d="M10 1.8v3M10 15.2v3M1.8 10h3M15.2 10h3" />
  </svg>
);

function trackingStartedMessage(job: TrackingJob): string {
  if (job.alreadyRunning) {
    return `Already sending hourly OTM updates for ${job.shipmentNbr} (${job.runsDone} of ${job.runsTotal} sent)`;
  }
  return `Hourly OTM tracking started for ${job.shipmentNbr}: ${job.runsTotal} updates over 24 hours`;
}

function TrackButton({ s }: { s: OtmShipment }): React.ReactElement {
  const navigate = useNavigate();
  const btn = useHoverStyle(TRACK_BTN, { background: '#3A5255' });
  const flash = useTrackingStore((state) => state.flash);
  const trackContainer = useTrackingStore((state) => state.trackContainer);
  // The toast lives in the persistent app shell, so it still shows on the
  // live tracking screen this button navigates to.
  const startTracking = useStartDoorToDoorTracking({
    onSuccess: (job) => {
      flash(trackingStartedMessage(job));
    },
    onError: (error) => {
      flash(`Couldn't start hourly OTM tracking: ${error instanceof ApiError ? error.detail.message : 'unexpected error'}`);
    },
  });
  const { containerNbr, shippingLine } = s;

  if (!containerNbr || !shippingLine) {
    const reason = !containerNbr ? 'No container yet' : 'Carrier unknown';
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
        <button
          disabled
          aria-label={`Track ${containerNbr ?? s.shipmentNbr}`}
          title={
            !containerNbr
              ? 'OTM has no container number on this shipment yet'
              : "Couldn't tell the carrier from the container prefix or the customer, so there's no live lookup to make"
          }
          style={{ ...TRACK_BTN, background: '#E1EAEA', color: '#94A3B8', cursor: 'not-allowed' }}
        >
          {TARGET_ICON}
          Track
        </button>
        <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", color: '#94A3B8', whiteSpace: 'nowrap' }}>{reason}</span>
      </div>
    );
  }

  return (
    <button
      aria-label={`Track ${containerNbr}`}
      onClick={() => {
        // Not awaited: the live screen shouldn't wait on job creation.
        startTracking.mutate({ shipmentNbr: s.shipmentNbr, containerNbr, shippingLine });
        // Listed on the Track page's "Recently tracked"; the live screen saves
        // its status onto the card once it loads.
        trackContainer({
          no: containerNbr,
          shippingLine,
          lineSource: 'guessed',
          shipment: {
            shipmentNbr: s.shipmentNbr,
            customerName: s.customerName,
            route: s.sourceLocation || s.destLocation ? `${s.sourceLocation ?? '—'} → ${s.destLocation ?? '—'}` : null,
          },
        });
        navigate(AppRoutes.liveDetail(shippingLine, containerNbr), { state: BACK_TO_SHIPMENTS });
      }}
      style={btn.style}
      onMouseEnter={btn.onMouseEnter}
      onMouseLeave={btn.onMouseLeave}
    >
      {TARGET_ICON}
      Track
    </button>
  );
}

function ShipmentTableRow({ row }: { row: ShipmentRow }): React.ReactElement {
  const hover = useHoverStyle({ background: '#fff' }, { background: '#F5F7F7' });
  const { s } = row;
  const shipmentMeta = [s.shipmentType, s.buType, s.obType].filter(Boolean).join(' · ');

  return (
    <tr style={hover.style} onMouseEnter={hover.onMouseEnter} onMouseLeave={hover.onMouseLeave}>
      <td style={TD}>
        <div title={s.shipmentNbr} style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.03em', color: '#1E293B', ...ELLIPSIS }}>
          {s.shipmentNbr}
        </div>
        {s.bookingNbr && <div style={{ ...SUB, font: "500 10.5px 'IBM Plex Mono',monospace", ...ELLIPSIS }}>BKG {s.bookingNbr}</div>}
        {shipmentMeta && (
          <div title={shipmentMeta} style={{ ...SUB, marginTop: '1px', font: "500 10px 'IBM Plex Mono',monospace", color: '#94A3B8', ...ELLIPSIS }}>
            {shipmentMeta}
          </div>
        )}
      </td>

      <td style={TD}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <span style={{ width: '34px', height: '22px', flex: 'none', borderRadius: '4px', background: row.badge.bg, color: row.badge.fg, font: "600 9px/22px 'IBM Plex Mono',monospace", textAlign: 'center', letterSpacing: '.03em' }}>
            {row.badge.label}
          </span>
          <div style={{ minWidth: 0 }}>
            {s.containerNbr ? (
              <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.035em', color: '#1E293B', whiteSpace: 'nowrap' }}>{pretty(s.containerNbr)}</div>
            ) : (
              <div style={MUTED}>Not assigned</div>
            )}
            <div style={{ ...SUB, ...ELLIPSIS }}>{row.containerSub}</div>
            {row.voyage && <div style={{ ...SUB, marginTop: '1px', fontSize: '10px', color: '#94A3B8', ...ELLIPSIS }}>{row.voyage}</div>}
          </div>
        </div>
      </td>

      <td style={TD}>
        {s.customerName ? (
          <div title={s.customerName} style={{ fontSize: '12px', color: '#1E293B', ...ELLIPSIS }}>
            {s.customerName}
          </div>
        ) : (
          <div style={MUTED}>No customer</div>
        )}
        {s.serviceProvider && <div style={{ ...SUB, ...ELLIPSIS }}>via {s.serviceProvider}</div>}
      </td>

      <td style={TD}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', font: "600 11px 'IBM Plex Mono',monospace", letterSpacing: '.05em' }}>
          <span>{s.sourceLocation ?? '—'}</span>
          <svg width="13" height="9" viewBox="0 0 14 9" fill="none" stroke="#C3D5D6" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
            <path d="M1 4.5h11M9 1.5l3 3-3 3" />
          </svg>
          <span>{s.destLocation ?? '—'}</span>
        </div>
        {s.numStops !== null && <div style={SUB}>{s.numStops} {s.numStops === 1 ? 'stop' : 'stops'}</div>}
      </td>

      <td style={TD}>
        {row.scheduleMain ? <div style={{ ...MONO, whiteSpace: 'nowrap' }}>{row.scheduleMain}</div> : <div style={MUTED}>Not planned</div>}
        {row.scheduleSub && <div style={{ marginTop: '2px', font: "500 10px 'IBM Plex Mono',monospace", color: '#64748B', whiteSpace: 'nowrap' }}>{row.scheduleSub}</div>}
      </td>

      <td style={TD}>
        {row.cargoMain || row.cargoSub ? (
          <>
            {row.cargoMain && <div style={{ fontSize: '12px', color: '#1E293B', ...ELLIPSIS }}>{row.cargoMain}</div>}
            {row.cargoSub && <div style={{ ...SUB, ...ELLIPSIS }}>{row.cargoSub}</div>}
          </>
        ) : (
          <div style={MUTED}>—</div>
        )}
      </td>

      <td style={TD}>
        {s.truckNbr || s.driverName ? (
          <>
            <div style={{ ...MONO, ...ELLIPSIS }}>{s.truckNbr ?? '—'}</div>
            {s.driverName && <div title={s.driverName} style={{ ...SUB, ...ELLIPSIS }}>{s.driverName}</div>}
          </>
        ) : (
          <div style={MUTED}>Not assigned</div>
        )}
      </td>

      <td style={TD}>
        <span
          style={{
            display: 'inline-flex', alignItems: 'center', height: '20px', padding: '0 8px', borderRadius: '5px', whiteSpace: 'nowrap',
            background: row.status.tone.bg, color: row.status.tone.fg, border: `1px solid ${row.status.tone.bd}`,
            font: "600 10.5px 'Instrument Sans'", letterSpacing: '.01em',
          }}
        >
          {row.status.label}
        </span>
        {row.eventLine && <div title={row.eventLine} style={{ ...SUB, marginTop: '5px', fontSize: '10px', ...ELLIPSIS }}>{row.eventLine}</div>}
      </td>

      <td style={{ ...TD, textAlign: 'right' }}>
        <TrackButton s={s} />
      </td>
    </tr>
  );
}

function MessageRow({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <tr>
      <td colSpan={COLS.length} style={{ padding: '38px 14px', textAlign: 'center', fontSize: '13px', color: '#64748B' }}>
        {children}
      </td>
    </tr>
  );
}

export function ShipmentsPage(): React.ReactElement {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const { data, isPending, isError, error, refetch, isFetching, dataUpdatedAt } = useDoorToDoorShipments();

  // "starts in 3d" is measured from when the list was fetched, not from the
  // render: stable across re-renders, and honest about the data's age.
  const allRows = (data ?? []).map((s) => buildRow(s, dataUpdatedAt));
  const q = query.trim().toUpperCase();
  const compactQ = q.replace(/[\s-]+/g, '');
  const rows = q ? allRows.filter((r) => r.haystack.includes(q) || (!!compactQ && !!r.s.containerNbr?.includes(compactQ))) : allRows;
  const liveCount = allRows.filter((r) => r.s.containerNbr && r.s.shippingLine).length;

  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '14px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B' },
    { background: '#C3D5D6', color: '#1E293B' },
  );
  const refreshBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '30px', padding: '0 11px', borderRadius: '7px', border: '1px solid #C3D5D6', background: '#fff', font: "500 12px 'Instrument Sans'", color: '#1E293B', flex: 'none' },
    { background: '#F5F7F7' },
  );

  return (
    <div style={{ padding: '20px 24px 60px', maxWidth: '1560px' }}>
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

      <div style={{ marginBottom: '20px' }}>
        <h1 style={{ margin: '0 0 5px', font: "700 25px/1.1 'Instrument Sans'", letterSpacing: '-.028em' }}>Shipments</h1>
        <p style={{ margin: 0, fontSize: '13px', color: '#64748B' }}>
          {data
            ? `${data.length} door-to-door ${data.length === 1 ? 'shipment' : 'shipments'} from OTM · ${liveCount} trackable live via JSONCargo — press Track on a row to open its live status and map`
            : 'Door-to-door shipments from OTM'}
        </p>
      </div>

      <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '400px', height: '32px', padding: '0 10px', borderRadius: '8px', border: `1px solid ${query ? '#4B686C' : '#C3D5D6'}`, background: '#fff' }}>
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#94A3B8" strokeWidth={1.7} strokeLinecap="round" style={{ flex: 'none' }}>
              <circle cx={8.8} cy={8.8} r={5.6} />
              <path d="M13 13l4 4" />
            </svg>
            <input
              aria-label="Search shipments"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
              placeholder="Shipment, container, booking, customer, truck or driver"
              style={{ flex: 1, minWidth: 0, height: '100%', border: 0, outline: 0, background: 'transparent', font: "500 12.5px 'Instrument Sans'" }}
            />
            {!!query && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                }}
                style={{ flex: 'none', width: '20px', height: '20px', display: 'grid', placeItems: 'center', border: 0, borderRadius: '5px', background: '#E1EAEA', padding: 0 }}
              >
                <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="#64748B" strokeWidth={1.6} strokeLinecap="round">
                  <path d="M2 2l6 6M8 2L2 8" />
                </svg>
              </button>
            )}
          </div>
          <div style={{ flex: 1 }} />
          {data && (
            <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>
              {rows.length} of {allRows.length} shown
            </span>
          )}
          <button
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
            style={{ ...refreshBtn.style, opacity: isFetching ? 0.6 : 1 }}
            onMouseEnter={refreshBtn.onMouseEnter}
            onMouseLeave={refreshBtn.onMouseLeave}
          >
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#4B686C" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 10a6 6 0 1 1-1.8-4.3M16 4v3.5h-3.5" />
            </svg>
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <colgroup>
            {COLS.map((col) => (
              <col key={col.label} style={col.width ? { width: col.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {COLS.map((col) => (
                <th key={col.label} scope="col" style={{ ...TH, textAlign: col.align ?? 'left' }}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isPending && <MessageRow>Loading door-to-door shipments from OTM…</MessageRow>}
            {isError && (
              <MessageRow>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderRadius: '9px', background: '#FBE1E5', border: '1px solid #D1A3AB', color: '#DC2626', textAlign: 'left' }}>
                  <span role="alert">{error instanceof ApiError ? error.detail.message : 'Could not load shipments.'}</span>
                  <button
                    onClick={() => {
                      void refetch();
                    }}
                    style={{ flex: 'none', height: '26px', padding: '0 11px', borderRadius: '6px', border: '1px solid #D1A3AB', background: '#fff', color: '#DC2626', font: "600 11.5px 'Instrument Sans'" }}
                  >
                    Retry
                  </button>
                </span>
              </MessageRow>
            )}
            {data && data.length === 0 && <MessageRow>No door-to-door shipments yet.</MessageRow>}
            {rows.map((row) => (
              <ShipmentTableRow key={row.s.shipmentNbr} row={row} />
            ))}
            {data && data.length > 0 && rows.length === 0 && <MessageRow>No shipments match “{query.trim()}”.</MessageRow>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
