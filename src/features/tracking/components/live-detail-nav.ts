// Router state the live tracking screen (LiveDetailPage) can be opened with.
import type { BackLinkState } from '@/shared/navigation/routes';

export interface LiveDetailNavState extends BackLinkState {
  /** The door-to-door shipment whose hourly OTM tracking job should start once
   * the screen's JSONCargo lookup succeeds — set only by Track in Shipments,
   * so a deep link or a card's "View detail" never starts a job. */
  startTrackingFor?: string;
}

export function startTrackingFrom(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as LiveDetailNavState).startTrackingFor;
  return typeof value === 'string' && value ? value : null;
}
