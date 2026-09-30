// The persistent app chrome — header, shared by every tracking screen.
// Ported from Tideline.dc.html's <header>, then trimmed down: the search
// field, the "LIVE · synced" status capsule, the exceptions/notifications
// bell, and the "Add tracking" button were all removed at the user's
// request, and a profile menu (name + logout) was added in their place.
// History/Exceptions/Live Map/Shared View and the detail pages are
// untouched — they're just no longer reachable from this header (Track's
// own stat tiles and "Open tracking history" link still reach History;
// nothing in this trimmed header links to Exceptions anymore). A single
// Shipments button was later added back, on request, as the way into the
// Shipments register from any screen.
import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import '../styles/tideline.css';
import { AppRoutes } from '@/shared/navigation/routes';
import { useHoverStyle } from '@/shared/ui/useHoverStyle';
import { useTrackingStore, useTrackingToast } from '../store/tracking-store';

// No real backend/session exists for this app (Tideline's design never had
// a login screen — see AppLayout/router.tsx's notes on this). The profile
// name is therefore fixed sample data, matching the sidebar avatar's "RK"
// initials that were already used elsewhere in this app before removal.
const CURRENT_USER_NAME = 'Rohan Kapoor';
const CURRENT_USER_INITIALS = 'RK';

function ShipmentsButton(): React.ReactElement {
  const navigate = useNavigate();
  const active = useLocation().pathname === AppRoutes.shipments;
  const btn = useHoverStyle(
    {
      display: 'flex', alignItems: 'center', gap: '8px', height: '38px', padding: '0 15px', borderRadius: '9px',
      border: '1px solid #C3D5D6', background: '#fff', color: '#1E293B', font: "600 13px 'Instrument Sans'", whiteSpace: 'nowrap', flex: 'none',
    },
    { background: '#F0F4F4', borderColor: '#99C3C3' },
  );

  return (
    <button
      aria-current={active ? 'page' : undefined}
      onClick={() => {
        navigate(AppRoutes.shipments);
      }}
      style={active ? { ...btn.style, background: '#E1EAEA', borderColor: '#99C3C3' } : btn.style}
      onMouseEnter={btn.onMouseEnter}
      onMouseLeave={btn.onMouseLeave}
    >
      <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#4B686C" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <rect x={2.5} y={3.5} width={15} height={13} rx={1.5} />
        <path d="M2.5 7.5h15M2.5 12h15M7.5 7.5v9" />
      </svg>
      Shipments
    </button>
  );
}

function ProfileMenu(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const flash = useTrackingStore((s) => s.flash);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
    };
  }, [open]);

  const trigger = useHoverStyle(
    { display: 'flex', alignItems: 'center', gap: '9px', height: '40px', padding: '0 6px 0 4px', borderRadius: '10px', border: '1px solid transparent', background: 'transparent' },
    { background: '#E1EAEA' },
  );

  return (
    <div ref={containerRef} style={{ position: 'relative', flex: 'none' }}>
      <button
        onClick={() => {
          setOpen((v) => !v);
        }}
        style={trigger.style}
        onMouseEnter={trigger.onMouseEnter}
        onMouseLeave={trigger.onMouseLeave}
      >
        <span
          style={{
            width: '30px', height: '30px', borderRadius: '50%', background: '#2B3E40', border: '1px solid #3A5255',
            display: 'grid', placeItems: 'center', font: "600 10px 'IBM Plex Mono',monospace", color: '#fff', letterSpacing: '.04em',
          }}
        >
          {CURRENT_USER_INITIALS}
        </span>
        <span style={{ font: "600 12.5px 'Instrument Sans'", color: '#1E293B', whiteSpace: 'nowrap' }}>{CURRENT_USER_NAME}</span>
        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#64748B" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(180deg)' : 'none' }}>
          <path d="M5 7.5l5 5 5-5" />
        </svg>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute', top: '48px', right: 0, minWidth: '220px', background: '#fff', border: '1px solid #C3D5D6',
            borderRadius: '10px', boxShadow: '0 18px 44px rgba(13,20,26,.14)', overflow: 'hidden', animation: 'tl-rise .16s ease-out', zIndex: 50,
          }}
        >
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #E1EAEA' }}>
            <div style={{ font: "600 13px 'Instrument Sans'", color: '#1E293B' }}>{CURRENT_USER_NAME}</div>
            <div style={{ marginTop: '2px', font: "500 11px 'IBM Plex Mono',monospace", color: '#64748B' }}>Operations</div>
          </div>
          <button
            onClick={() => {
              setOpen(false);
              flash('Logged out');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: '9px', width: '100%', height: '40px', padding: '0 14px', border: 0, background: 'transparent', font: "500 12.5px 'Instrument Sans'", color: '#DC2626', textAlign: 'left' }}
          >
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 17H4.5a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 4.5 3H8M13.5 14l4-4-4-4M17.3 10H8" />
            </svg>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

export function TrackingShell(): React.ReactElement {
  const toast = useTrackingToast();

  return (
    <div
      style={{
        minHeight: '100vh', minWidth: '1420px', display: 'flex', flexDirection: 'column', background: '#F5F7F7', color: '#1E293B',
        backgroundImage: 'radial-gradient(#E1EAEA 1px,transparent 1px)', backgroundSize: '26px 26px',
      }}
    >
      <header
        style={{
          height: '76px', flex: 'none', background: 'rgba(255,255,255,.86)', backdropFilter: 'blur(10px)',
          borderBottom: '1px solid #C3D5D6', display: 'flex', alignItems: 'center', gap: '18px', padding: '0 24px',
          position: 'sticky', top: 0, zIndex: 30,
        }}
      >
        <div
          style={{
            fontSize: 32,
            color: 'rgba(196, 21, 18, 1)',
            letterSpacing: '0.06em',
            fontFamily: '"Ethnocentric Rg", system-ui, sans-serif',
            lineHeight: 1,
            textShadow: '0 4px 16px rgba(196, 21, 18, 0.15)',
            flex: 'none',
          }}
        >
          NALSOFT
        </div>

        <div style={{ flex: 1 }} />
        <ShipmentsButton />
        <ProfileMenu />
      </header>

      <main style={{ flex: 1, minWidth: 0 }}>
        <Outlet />
      </main>

      {toast && (
        <div
          style={{
            position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 80,
            display: 'flex', alignItems: 'center', gap: '10px', height: '40px', padding: '0 16px', borderRadius: '10px',
            background: '#1E293B', color: '#fff', boxShadow: '0 12px 32px rgba(13,20,26,.28)', font: "500 12.5px 'Instrument Sans'",
            animation: 'tl-rise .2s ease-out',
          }}
        >
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#709FA2" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
          </svg>
          {toast}
        </div>
      )}
    </div>
  );
}
