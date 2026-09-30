// DESTINATION: src/app/router/router.tsx
//
// Parallel to flutter-bootstrap's core/router/app_router.dart: THE ONE
// aggregator that knows about every feature's routes. Features never import
// each other; they meet here.
//
// Every route is `lazy`, so a route's component and its whole dependency
// subtree land in a separate chunk. Route boundaries are the natural
// code-split point — a full page transition is already happening, so a
// loading state there is expected rather than jarring.
import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { AppLayout } from '@/app/AppLayout';
import { RequireAnonymous } from './RequireAuth';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { AppRoutes } from '@/shared/navigation/routes';
import { LoadingState } from '@/shared/ui/Spinner';

const routes: RouteObject[] = [
  {
    path: AppRoutes.root,
    element: <AppLayout />,
    // errorElement at the LAYOUT level means a thrown error keeps the app
    // chrome and replaces only the outlet.
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        // Tideline's design has no login screen — the whole app is the
        // product, not gated behind an auth flow that doesn't exist yet.
        // `/login` below stays wired for whenever a real one is added.
        hydrateFallbackElement: <LoadingState />,
        lazy: async () => {
          const { TrackingShell } = await import('@/features/tracking/components/TrackingShell');
          return { Component: TrackingShell };
        },
        children: [
          {
            index: true,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { TrackPage } = await import('@/features/tracking/components/TrackPage');
              return { Component: TrackPage };
            },
          },
          {
            path: '/track/:containerNumber',
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { TrackDeepLinkPage } = await import('@/features/tracking/components/TrackDeepLinkPage');
              return { Component: TrackDeepLinkPage };
            },
          },
          {
            path: AppRoutes.history,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { HistoryPage } = await import('@/features/tracking/components/HistoryPage');
              return { Component: HistoryPage };
            },
          },
          {
            path: '/tracking/:id',
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { DetailPage } = await import('@/features/tracking/components/DetailPage');
              return { Component: DetailPage };
            },
          },
          {
            path: AppRoutes.exceptions,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { ExceptionsPage } = await import('@/features/tracking/components/ExceptionsPage');
              return { Component: ExceptionsPage };
            },
          },
          {
            path: AppRoutes.map,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { MapPage } = await import('@/features/tracking/components/MapPage');
              return { Component: MapPage };
            },
          },
          {
            path: AppRoutes.share,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { SharePage } = await import('@/features/tracking/components/SharePage');
              return { Component: SharePage };
            },
          },
          {
            path: AppRoutes.shipments,
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { ShipmentsPage } = await import('@/features/tracking/components/ShipmentsPage');
              return { Component: ShipmentsPage };
            },
          },
          {
            path: '/live/:shippingLine/:no',
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { LiveDetailPage } = await import('@/features/tracking/components/LiveDetailPage');
              return { Component: LiveDetailPage };
            },
          },
          {
            path: '/bol/:shippingLine/:bl',
            hydrateFallbackElement: <LoadingState />,
            lazy: async () => {
              const { BillOfLadingPage } = await import('@/features/tracking/components/BillOfLadingPage');
              return { Component: BillOfLadingPage };
            },
          },
        ],
      },
      {
        path: AppRoutes.login,
        hydrateFallbackElement: <LoadingState />,
        lazy: async () => {
          const { LoginPage } = await import('@/features/auth/components/LoginPage');
          return {
            element: (
              <RequireAnonymous>
                <LoginPage />
              </RequireAnonymous>
            ),
          };
        },
      },
      {
        path: AppRoutes.notFound,
        hydrateFallbackElement: <LoadingState />,
        lazy: async () => {
          const { NotFoundPage } = await import('@/features/errors/components/NotFoundPage');
          return { Component: NotFoundPage };
        },
      },
    ],
  },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  // basename keeps subpath deployments working: the same build served from
  // https://host/some-app/ needs the router to strip that prefix. It is fed by
  // Vite's BASE_URL, which comes from the BASE_PATH build arg — so this is
  // never hardcoded per environment.
  return createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });
}
