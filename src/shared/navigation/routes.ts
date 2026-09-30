// DESTINATION: src/app/router/routes.ts
//
// Parallel to flutter-bootstrap's core/router/routes.dart, and it carries the
// same load-bearing consequence:
//
//   CROSS-FEATURE NAVIGATION CARRIES NO IMPORT.
//
// Feature A navigating to feature B uses a STRING owned here, not a symbol
// imported from feature B. That is what keeps the import-boundary rule
// enforceable — otherwise every navigation would be a boundary violation, and
// the rule would have to be abandoned or exempted into meaninglessness.
export const AppRoutes = {
  root: '/',
  login: '/login',
  history: '/history',
  // Deep-link entry point for another application embedding this one: it
  // hands us a bare container number and expects to land straight in a
  // search for it, with no UI of its own — see TrackDeepLinkPage.
  trackDeepLink: (containerNumber: string): string => `/track/${encodeURIComponent(containerNumber)}`,
  trackingDetail: (id: string): string => `/tracking/${id}`,
  liveDetail: (shippingLine: string, trackingNumber: string): string =>
    `/live/${shippingLine}/${encodeURIComponent(trackingNumber)}`,
  billOfLading: (shippingLine: string, billOfLading: string): string =>
    `/bol/${shippingLine}/${encodeURIComponent(billOfLading)}`,
  exceptions: '/exceptions',
  map: '/map',
  share: '/share',
  shipments: '/shipments',
  notFound: '*',
} as const;

/** Router `state` a screen can be opened with so its back button returns to
 * whichever screen opened it, instead of that screen's fixed default — e.g.
 * the live detail page returning to Shipments rather than to Track. */
export interface BackLinkState {
  backTo: string;
  backLabel: string;
}

export function backLinkFrom(state: unknown): BackLinkState | null {
  if (!state || typeof state !== 'object') return null;
  const { backTo, backLabel } = state as Partial<BackLinkState>;
  return typeof backTo === 'string' && typeof backLabel === 'string' ? { backTo, backLabel } : null;
}

/** Where an unauthenticated user is sent, and where they return to. */
export const REDIRECT_PARAM = 'redirectTo';

export function loginWithRedirect(from: string): string {
  return `${AppRoutes.login}?${REDIRECT_PARAM}=${encodeURIComponent(from)}`;
}
