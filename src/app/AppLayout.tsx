// DESTINATION: src/app/AppLayout.tsx
//
// The persistent shell every route renders inside. Parallel to flutter's
// AppScaffold, and it owns the same things: the outer gutter, the skip link,
// and the theme class that the token stylesheet keys off.
import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { useTheme } from '@/shared/store/ui-store';

function applyTheme(theme: 'light' | 'dark' | 'system'): void {
  const root = document.documentElement;
  const prefersDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', prefersDark);
}

export function AppLayout(): React.ReactElement {
  const theme = useTheme();

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    // Follow the OS while (and only while) the user has chosen 'system'.
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => {
      applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, [theme]);

  return (
    <div className="min-h-dvh bg-bg text-fg">
      {/* Keyboard users land here first and can jump past the nav. Visible
          only on focus, which is why it is not `hidden`. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded-control focus:bg-surface focus:p-2"
      >
        Skip to content
      </a>
      {/* Tideline owns its own persistent chrome (TrackingShell's sidebar +
          header), so this layout stays a bare composition root. */}
      <Outlet />
    </div>
  );
}
