// The persistent app chrome — dark icon rail + search header — shared by
// every tracking screen. Ported from the <aside>/<header> in Tideline.dc.html.
import { useMemo, useState, type CSSProperties } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import '../styles/tideline.css';
import { AppRoutes } from '@/shared/navigation/routes';
import { clickableRow } from '@/shared/ui/clickableRow';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { CONTAINERS } from '../domain/containers-data';
import { CARRIERS } from '../domain/constants';
import { carrierBadgeLabel, laneShort, pillStyle, statusOf, worst } from '../domain/derive';
import { useTrackingToast } from '../store/tracking-store';

interface NavItem {
  to: string;
  label: string;
  d: string;
  badge?: number;
  active: boolean;
}

function crumbFor(pathname: string): string {
  if (pathname === AppRoutes.root) return 'Track';
  if (pathname === AppRoutes.history) return 'Tracking history';
  if (pathname.startsWith('/tracking/')) return 'Container detail';
  if (pathname === AppRoutes.exceptions) return 'Exceptions';
  if (pathname === AppRoutes.map) return 'Live map';
  if (pathname === AppRoutes.share) return 'Shared link';
  return '';
}

function NavButton({ item }: { item: NavItem }): React.ReactElement {
  const baseStyle: CSSProperties = {
    position: 'relative',
    width: '42px',
    height: '38px',
    borderRadius: '9px',
    border: 0,
    background: item.active ? '#46545C' : 'transparent',
    display: 'grid',
    placeItems: 'center',
  };
  const { style, onMouseEnter, onMouseLeave } = useHoverStyle(
    baseStyle,
    item.active ? {} : { background: '#313D44' },
  );
  const barStyle: CSSProperties = {
    position: 'absolute',
    left: '-12px',
    top: '9px',
    width: '3px',
    height: '20px',
    borderRadius: '2px',
    background: item.active ? '#D3A253' : 'transparent',
  };
  return (
    <Link to={item.to} title={item.label} style={style} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      <span style={barStyle} />
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path
          d={item.d}
          stroke={item.active ? '#FFFFFF' : '#5E7280'}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!!item.badge && (
        <span
          style={{
            position: 'absolute',
            top: '6px',
            right: '8px',
            minWidth: '15px',
            height: '15px',
            padding: '0 3px',
            borderRadius: '8px',
            background: '#D3A253',
            color: '#262F35',
            font: "600 9px/15px 'IBM Plex Mono',monospace",
            textAlign: 'center',
          }}
        >
          {item.badge}
        </span>
      )}
    </Link>
  );
}

export function TrackingShell(): React.ReactElement {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useTrackingToast();
  const [q, setQ] = useState('');

  // Two distinct counts, matching the source prototype: the sidebar's
  // Exceptions badge counts any flagged container, while the header bell
  // counts only critical-severity ones.
  const flaggedCount = useMemo(() => CONTAINERS.filter(worst).length, []);
  const critCount = useMemo(() => CONTAINERS.filter((c) => worst(c) === 'critical').length, []);

  const navItems: NavItem[] = [
    { to: AppRoutes.root, label: 'Track a container', d: 'M10 4.2v11.6M4.2 10h11.6', active: location.pathname === AppRoutes.root },
    {
      to: AppRoutes.history,
      label: 'Tracking history',
      d: 'M3.5 3.5h5.5v5.5H3.5zM11 3.5h5.5v5.5H11zM3.5 11h5.5v5.5H3.5zM11 11h5.5v5.5H11z',
      active: location.pathname === AppRoutes.history || location.pathname.startsWith('/tracking/'),
    },
    {
      to: AppRoutes.exceptions,
      label: 'Exceptions',
      d: 'M10 3.2 17.2 16H2.8L10 3.2ZM10 8v3.4M10 13.6h.01',
      badge: flaggedCount,
      active: location.pathname === AppRoutes.exceptions,
    },
    {
      to: AppRoutes.map,
      label: 'Live map',
      d: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM2.6 10h14.8M10 2.6c2 2.2 3 4.7 3 7.4s-1 5.2-3 7.4c-2-2.2-3-4.7-3-7.4s1-5.2 3-7.4Z',
      active: location.pathname === AppRoutes.map,
    },
    {
      to: AppRoutes.share,
      label: 'Shared view',
      d: 'M8.5 11.5a3 3 0 0 0 4.2 0l2.4-2.4a3 3 0 0 0-4.2-4.2l-.7.7M11.5 8.5a3 3 0 0 0-4.2 0l-2.4 2.4a3 3 0 0 0 4.2 4.2l.7-.7',
      active: location.pathname === AppRoutes.share,
    },
  ];

  const query = q.trim().toLowerCase();
  const hits = query
    ? CONTAINERS.filter((c) =>
        (c.no + c.bl + c.bkg + c.ref + c.vessel + c.pol.name + c.pod.name)
          .toLowerCase()
          .replace(/\s/g, '')
          .includes(query.replace(/\s/g, '')),
      )
    : [];
  const showResults = query.length > 0;
  const results = hits.slice(0, 6);

  const addBtn = useHoverStyle(
    {
      height: '32px',
      padding: '0 14px',
      borderRadius: '8px',
      border: 0,
      background: '#33414A',
      color: '#fff',
      font: "600 12.5px 'Instrument Sans'",
      display: 'flex',
      alignItems: 'center',
      gap: '7px',
      whiteSpace: 'nowrap',
      flex: 'none',
    },
    { background: '#46545C' },
  );
  const bellBtn = useHoverStyle(
    {
      position: 'relative',
      width: '32px',
      height: '32px',
      borderRadius: '8px',
      border: '1px solid #D6C08F',
      background: '#fff',
      display: 'grid',
      placeItems: 'center',
    },
    { background: '#F5EDD9' },
  );

  return (
    <div
      style={{
        minHeight: '100vh', minWidth: '1420px', display: 'flex', background: '#F1E4C9', color: '#33414A',
        backgroundImage: 'radial-gradient(#E4CFA0 1px,transparent 1px)', backgroundSize: '26px 26px',
      }}
    >
      <aside
        style={{
          width: '66px', flex: 'none', background: '#262F35', display: 'flex', flexDirection: 'column',
          alignItems: 'center', padding: '14px 0 16px', gap: '6px', position: 'sticky', top: 0, height: '100vh', zIndex: 40,
        }}
      >
        <Link
          to={AppRoutes.history}
          style={{
            width: '34px', height: '34px', borderRadius: '9px', background: '#D3A253', display: 'grid',
            placeItems: 'center', marginBottom: '12px', cursor: 'pointer', boxShadow: '0 4px 14px rgba(255,107,44,.4)',
          }}
        >
          <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
            <path d="M2.5 6.5h15M2.5 10h15M2.5 13.5h15" stroke="#262F35" strokeWidth={2} strokeLinecap="round" />
          </svg>
        </Link>
        {navItems.map((item) => (
          <NavButton key={item.to} item={item} />
        ))}
        <div style={{ flex: 1 }} />
        <div
          style={{
            width: '30px', height: '30px', borderRadius: '50%', background: '#3E4B52', border: '1px solid #55646C',
            display: 'grid', placeItems: 'center', font: "600 10px 'IBM Plex Mono',monospace", color: '#8FA3B0', letterSpacing: '.04em',
          }}
        >
          RK
        </div>
      </aside>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header
          style={{
            height: '58px', flex: 'none', background: 'rgba(255,255,255,.86)', backdropFilter: 'blur(10px)',
            borderBottom: '1px solid #DFCBA0', display: 'flex', alignItems: 'center', gap: '18px', padding: '0 24px',
            position: 'sticky', top: 0, zIndex: 30,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '9px', width: '196px', flex: 'none' }}>
            <span style={{ font: "700 15px/1 'Instrument Sans'", letterSpacing: '-.02em' }}>TIDELINE</span>
            <span style={{ font: "500 9px/1 'IBM Plex Mono',monospace", letterSpacing: '.13em', color: '#7A6E52', textTransform: 'uppercase' }}>
              {crumbFor(location.pathname)}
            </span>
          </div>

          <div style={{ position: 'relative', flex: 1, maxWidth: '520px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', height: '34px', padding: '0 11px', border: '1px solid #D6C08F', borderRadius: '8px', background: '#F7EFDD' }}>
              <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#9C8F70" strokeWidth={1.7} strokeLinecap="round">
                <circle cx={8.8} cy={8.8} r={5.6} />
                <path d="M13 13l4 4" />
              </svg>
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                }}
                placeholder="Search container, B/L, booking, PO or vessel…"
                style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: '13px', letterSpacing: '-.005em' }}
              />
              <span style={{ font: "500 10px 'IBM Plex Mono',monospace", color: '#8C7F60', border: '1px solid #DFCBA0', borderRadius: '4px', padding: '2px 5px' }}>
                ⌘K
              </span>
            </div>
            {showResults && (
              <div
                style={{
                  position: 'absolute', top: '40px', left: 0, right: 0, background: '#fff', border: '1px solid #DFCBA0',
                  borderRadius: '10px', boxShadow: '0 18px 44px rgba(13,20,26,.14)', overflow: 'hidden',
                  animation: 'tl-rise .16s ease-out', zIndex: 50,
                }}
              >
                <div style={{ padding: '8px 13px', borderBottom: '1px solid #EBDCB8', font: "500 10px 'IBM Plex Mono',monospace", letterSpacing: '.1em', color: '#7A6E52', textTransform: 'uppercase' }}>
                  {results.length} match{results.length === 1 ? '' : 'es'} for “{q}”
                </div>
                {results.map((r) => {
                  const carrier = CARRIERS[r.cc]!;
                  const status = statusOf(r);
                  return (
                    <div
                      key={r.id}
                      {...clickableRow(() => {
                        navigate(AppRoutes.trackingDetail(r.id));
                        setQ('');
                      })}
                      style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 13px', borderBottom: '1px solid #EFE3C2', cursor: 'pointer' }}
                    >
                      <span style={{ width: '30px', height: '22px', flex: 'none', borderRadius: '4px', background: carrier.bg, color: carrier.fg, font: "600 9px/22px 'IBM Plex Mono',monospace", textAlign: 'center', letterSpacing: '.03em' }}>
                        {carrierBadgeLabel(r)}
                      </span>
                      <span style={{ font: "600 12.5px 'IBM Plex Mono',monospace", letterSpacing: '.02em' }}>{r.no}</span>
                      <span style={{ fontSize: '11.5px', color: '#8C7F60' }}>{laneShort(r)}</span>
                      <span style={{ flex: 1 }} />
                      <span style={pillStyle(status)}>{status}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', height: '28px', padding: '0 11px', borderRadius: '14px', background: '#E9F3EF', border: '1px solid #CAE1DC' }}>
            <span style={{ position: 'relative', width: '6px', height: '6px', borderRadius: '50%', background: '#4FA396' }}>
              <span style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: '#4FA396', animation: 'tl-ping 2s ease-out infinite' }} />
            </span>
            <span style={{ font: "500 11px 'IBM Plex Mono',monospace", color: '#316F64', letterSpacing: '.01em', whiteSpace: 'nowrap' }}>LIVE · synced 2m ago</span>
          </div>
          <button
            onClick={() => {
              navigate(AppRoutes.exceptions);
            }}
            style={bellBtn.style}
            onMouseEnter={bellBtn.onMouseEnter}
            onMouseLeave={bellBtn.onMouseLeave}
          >
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#574B34" strokeWidth={1.6} strokeLinecap="round">
              <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 3.5-1.5 5-1.5 5h12s-1.5-1.5-1.5-5A4.5 4.5 0 0 0 10 3ZM8.4 16a1.8 1.8 0 0 0 3.2 0" />
            </svg>
            <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '16px', height: '16px', borderRadius: '8px', background: '#C4372A', color: '#fff', font: "600 9px/16px 'IBM Plex Mono',monospace", textAlign: 'center' }}>
              {critCount}
            </span>
          </button>
          <button
            onClick={() => {
              navigate(AppRoutes.root);
            }}
            style={addBtn.style}
            onMouseEnter={addBtn.onMouseEnter}
            onMouseLeave={addBtn.onMouseLeave}
          >
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round">
              <path d="M10 4v12M4 10h12" />
            </svg>
            Add tracking
          </button>
        </header>

        <main style={{ flex: 1, minWidth: 0 }}>
          <Outlet />
        </main>
      </div>

      {toast && (
        <div
          style={{
            position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 80,
            display: 'flex', alignItems: 'center', gap: '10px', height: '40px', padding: '0 16px', borderRadius: '10px',
            background: '#33414A', color: '#fff', boxShadow: '0 12px 32px rgba(13,20,26,.28)', font: "500 12.5px 'Instrument Sans'",
            animation: 'tl-rise .2s ease-out',
          }}
        >
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#63B4A6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
          </svg>
          {toast}
        </div>
      )}
    </div>
  );
}
