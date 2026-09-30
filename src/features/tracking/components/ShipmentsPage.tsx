// The "Shipments" register — every shipment on file alongside the container
// moving under it: one row per container, with the shipment's own details
// (bill of lading, booking, PO, parties, cargo) next to the container's
// (type, route, vessel, status, ETA). Each row ends in a Track action that
// opens the live tracking screen (LiveDetailPage), which queries JSONCargo
// with that container number.
//
// Rows are built from the same sample dataset HistoryPage renders — there is
// no shipments backend yet — so `ROWS` below is the one place a real source
// would plug in.
import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import type { BackLinkState } from '@/shared/navigation/routes';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { shippingLineForCarrierName } from '../api/jsoncargo.types';
import type { JsonCargoShippingLine } from '../api/jsoncargo.types';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS, DAY, IDX, NOW } from '../domain/constants';
import { carrierBadgeLabel, etaOf, pillStyle, statusOf } from '../domain/derive';
import { fmtD } from '../domain/format';
import type { ContainerRecord } from '../domain/types';

interface ShipmentRow {
  c: ContainerRecord;
  /** The compact number the tracking API is queried with — `c.no` is the
   * spaced display form (`MSCU 731 4020`). */
  containerNo: string;
  carrierName: string;
  cc: string;
  ccBg: string;
  ccFg: string;
  status: string;
  cargoMain: string;
  cargoSub: string;
  destCode: string;
  destName: string;
  eta: string;
  etaSub: string;
  etaSubColor: string;
  shippingLine: JsonCargoShippingLine | null;
  haystack: string;
}

function buildRow(c: ContainerRecord): ShipmentRow {
  const carrier = CARRIERS[c.cc]!;
  const eta = etaOf(c);
  const etaDays = Math.round((eta - NOW.getTime()) / DAY);
  const arrived = IDX[c.at]! >= IDX.pod_arrive!;
  const dest = c.icd || c.pod;
  const containerNo = c.no.replace(/\s/g, '');
  const [cargoMain = c.cargo, ...cargoRest] = c.cargo.split(' · ');

  return {
    c,
    containerNo,
    carrierName: carrier.name,
    cc: carrierBadgeLabel(c),
    ccBg: carrier.bg,
    ccFg: carrier.fg,
    status: statusOf(c),
    cargoMain,
    cargoSub: cargoRest.join(' · '),
    destCode: dest.code,
    destName: dest.name,
    eta: fmtD(eta),
    etaSub: c.slip > 0 ? `+${c.slip}d vs original` : arrived ? 'arrived' : etaDays >= 0 ? `in ${etaDays} days` : '',
    etaSubColor: c.slip > 0 ? '#DC2626' : '#64748B',
    // The shipment record already names the carrier moving the box, so the
    // live lookup uses it as-is instead of guessing one from the container's
    // owner prefix the way a bare search has to (see LiveRequestCard). OOCL
    // and Hamburg Süd have no JSONCargo path and resolve to null here.
    shippingLine: shippingLineForCarrierName(carrier.name),
    haystack: [containerNo, c.no, c.bl, c.bkg, c.ref, c.shipper, c.consignee, c.vessel, carrier.name, c.pol.name, dest.name]
      .join(' ')
      .toUpperCase(),
  };
}

const ROWS: ShipmentRow[] = CONTAINERS.slice()
  .sort((a, b) => new Date(b.t0).getTime() - new Date(a.t0).getTime())
  .map(buildRow);
const SHIPMENT_COUNT = new Set(ROWS.map((r) => r.c.bkg)).size;
const LIVE_COUNT = ROWS.filter((r) => r.shippingLine).length;

const BACK_TO_SHIPMENTS: BackLinkState = { backTo: AppRoutes.shipments, backLabel: 'Shipments' };

// Fixed widths for every column whose content has a known shape; the
// shipper/consignee column, the longest free text, takes whatever is left.
const COLS: Array<{ label: string; width?: string; align?: 'right' }> = [
  { label: 'Shipment', width: '156px' },
  { label: 'Container', width: '184px' },
  { label: 'Shipper → Consignee' },
  { label: 'Cargo', width: '164px' },
  { label: 'Route', width: '172px' },
  { label: 'Vessel', width: '150px' },
  { label: 'Status', width: '122px' },
  { label: 'ETA', width: '128px' },
  { label: 'Action', width: '104px', align: 'right' },
];

const TH: CSSProperties = {
  height: '36px', padding: '0 14px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4',
  font: "500 9.5px 'IBM Plex Mono',monospace", letterSpacing: '.1em', textTransform: 'uppercase', color: '#64748B', whiteSpace: 'nowrap',
};
const TD: CSSProperties = { padding: '12px 14px', borderBottom: '1px solid #E1EAEA', verticalAlign: 'middle' };
const SUB: CSSProperties = { marginTop: '3px', fontSize: '10.5px', color: '#64748B' };
const ELLIPSIS: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const MONO_CODE: CSSProperties = { font: "600 11px 'IBM Plex Mono',monospace", letterSpacing: '.05em' };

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

function TrackButton({ row }: { row: ShipmentRow }): React.ReactElement {
  const navigate = useNavigate();
  const btn = useHoverStyle(TRACK_BTN, { background: '#3A5255' });
  const { shippingLine, containerNo } = row;

  if (!shippingLine) {
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
        <button
          disabled
          aria-label={`Track ${containerNo}`}
          title={`Live tracking isn't available for ${row.carrierName} — JSONCargo doesn't cover this carrier`}
          style={{ ...TRACK_BTN, background: '#E1EAEA', color: '#94A3B8', cursor: 'not-allowed' }}
        >
          {TARGET_ICON}
          Track
        </button>
        <span style={{ font: "500 9.5px 'IBM Plex Mono',monospace", color: '#94A3B8', whiteSpace: 'nowrap' }}>No live feed</span>
      </div>
    );
  }

  return (
    <button
      aria-label={`Track ${containerNo}`}
      onClick={() => {
        navigate(AppRoutes.liveDetail(shippingLine, containerNo), { state: BACK_TO_SHIPMENTS });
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
  const { c } = row;
  const hasBl = c.bl !== '—';

  return (
    <tr style={hover.style} onMouseEnter={hover.onMouseEnter} onMouseLeave={hover.onMouseLeave}>
      <td style={TD}>
        <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.03em', color: hasBl ? '#1E293B' : '#94A3B8', ...ELLIPSIS }}>
          {hasBl ? c.bl : 'B/L pending'}
        </div>
        <div style={{ ...SUB, font: "500 10.5px 'IBM Plex Mono',monospace" }}>BKG {c.bkg}</div>
        <div style={{ ...SUB, marginTop: '1px', font: "500 10.5px 'IBM Plex Mono',monospace", color: '#94A3B8' }}>{c.ref}</div>
      </td>

      <td style={TD}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <span style={{ width: '30px', height: '22px', flex: 'none', borderRadius: '4px', background: row.ccBg, color: row.ccFg, font: "600 9px/22px 'IBM Plex Mono',monospace", textAlign: 'center', letterSpacing: '.03em' }}>
            {row.cc}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.035em', color: '#1E293B', whiteSpace: 'nowrap' }}>{c.no}</div>
            <div style={{ ...SUB, ...ELLIPSIS }}>
              {row.carrierName} · {c.iso} · {c.ctype}
            </div>
          </div>
        </div>
      </td>

      <td style={TD}>
        <div title={c.shipper} style={{ fontSize: '12px', color: '#1E293B', ...ELLIPSIS }}>
          {c.shipper}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '4px', minWidth: 0 }}>
          <svg width="11" height="8" viewBox="0 0 14 9" fill="none" stroke="#99C3C3" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
            <path d="M1 4.5h11M9 1.5l3 3-3 3" />
          </svg>
          <span title={c.consignee} style={{ fontSize: '11.5px', color: '#64748B', ...ELLIPSIS }}>
            {c.consignee}
          </span>
        </div>
      </td>

      <td style={TD}>
        <div style={{ fontSize: '12px', color: '#1E293B', ...ELLIPSIS }}>{row.cargoMain}</div>
        {!!row.cargoSub && <div style={{ ...SUB, ...ELLIPSIS }} title={row.cargoSub}>{row.cargoSub}</div>}
      </td>

      <td style={TD}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <div style={{ flex: 'none' }}>
            <div style={MONO_CODE}>{c.pol.code}</div>
            <div style={{ ...SUB, marginTop: '2px', fontSize: '10px', whiteSpace: 'nowrap' }}>{c.pol.name}</div>
          </div>
          <svg width="13" height="9" viewBox="0 0 14 9" fill="none" stroke="#C3D5D6" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
            <path d="M1 4.5h11M9 1.5l3 3-3 3" />
          </svg>
          <div style={{ minWidth: 0 }}>
            <div style={MONO_CODE}>{row.destCode}</div>
            <div title={row.destName} style={{ ...SUB, marginTop: '2px', fontSize: '10px', ...ELLIPSIS }}>{row.destName}</div>
          </div>
        </div>
        {c.ts && <div style={{ marginTop: '4px', font: "500 9.5px 'IBM Plex Mono',monospace", color: '#94A3B8', letterSpacing: '.04em' }}>via {c.ts.code}</div>}
      </td>

      <td style={TD}>
        <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: '#1E293B', letterSpacing: '.01em', ...ELLIPSIS }}>{c.vessel}</div>
        <div style={SUB}>Voy {c.voy}</div>
      </td>

      <td style={TD}>
        <span style={pillStyle(row.status)}>{row.status}</span>
      </td>

      <td style={TD}>
        <div style={{ font: "500 11.5px 'IBM Plex Mono',monospace", color: '#1E293B' }}>{row.eta}</div>
        {!!row.etaSub && <div style={{ marginTop: '2px', font: "500 10px 'IBM Plex Mono',monospace", color: row.etaSubColor, whiteSpace: 'nowrap' }}>{row.etaSub}</div>}
      </td>

      <td style={{ ...TD, textAlign: 'right' }}>
        <TrackButton row={row} />
      </td>
    </tr>
  );
}

export function ShipmentsPage(): React.ReactElement {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const q = query.trim().toUpperCase();
  const compactQ = q.replace(/[\s-]+/g, '');
  const rows = q ? ROWS.filter((r) => r.haystack.includes(q) || (!!compactQ && r.containerNo.includes(compactQ))) : ROWS;

  const backBtn = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '6px', height: '26px', padding: '0 9px 0 6px', marginBottom: '14px', borderRadius: '6px', border: '1px solid transparent', background: 'transparent', font: "500 11.5px 'Instrument Sans'", color: '#64748B' },
    { background: '#C3D5D6', color: '#1E293B' },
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
          {SHIPMENT_COUNT} shipments · {ROWS.length} containers · {LIVE_COUNT} trackable live via JSONCargo — press Track on a row to open its live status and map
        </p>
      </div>

      <div style={{ background: '#fff', border: '1px solid #C3D5D6', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 2px rgba(13,20,26,.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', borderBottom: '1px solid #E1EAEA', background: '#F0F4F4' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '380px', height: '32px', padding: '0 10px', borderRadius: '8px', border: `1px solid ${query ? '#4B686C' : '#C3D5D6'}`, background: '#fff' }}>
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
              placeholder="Container, B/L, booking, PO, shipper or consignee"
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
          <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>
            {rows.length} of {ROWS.length} shown
          </span>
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
            {rows.map((row) => (
              <ShipmentTableRow key={row.c.id} row={row} />
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={COLS.length} style={{ padding: '38px 14px', textAlign: 'center', fontSize: '13px', color: '#64748B' }}>
                  No shipments match “{query.trim()}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
