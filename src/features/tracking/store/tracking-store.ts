// Client state for the tracking feature: the "your lookups" request history,
// per-container alert subscriptions, and the toast — all ephemeral, so this
// deliberately is NOT persisted (matches the source prototype's in-memory
// state, which resets on reload).
import { create } from 'zustand';
import { CONTAINERS, SEED_REQS } from '../domain/containers-data';
import { OWNER } from '../domain/constants';
import { checkDigit } from '../domain/format';
import { shippingLineForCarrierName } from '../api/jsoncargo.types';
import type { TrackingRequest } from '../domain/types';

interface SubmitOutcome {
  skippedCount: number;
}

interface TrackingState {
  reqs: TrackingRequest[];
  trackError: string | null;
  trackFix: string | null;
  toast: string | null;
  subscriptions: Record<string, boolean>;
  // Request ids that have already auto-navigated to their live detail page —
  // a live lookup (unlike the sample-data path's one-shot setTimeout
  // callback) resolves through a render-time query, so without this guard a
  // user who hits "back" from the detail page would land on a `TrackPage`
  // that immediately bounces them forward again on every re-render.
  liveNavigatedIds: Record<string, boolean>;
  submitTrack: (
    raw: string,
    onSingleResolved: (containerId: string) => void,
    selectedShippingLine?: string | null,
  ) => SubmitOutcome | null;
  clearTrackError: () => void;
  flash: (message: string) => void;
  toggleSubscription: (containerId: string) => void;
  markLiveNavigated: (requestId: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let resolveTimer: ReturnType<typeof setTimeout> | undefined;

export const useTrackingStore = create<TrackingState>()((set, get) => ({
  reqs: SEED_REQS,
  trackError: null,
  trackFix: null,
  toast: null,
  subscriptions: {},
  liveNavigatedIds: {},

  clearTrackError: () => {
    set({ trackError: null, trackFix: null });
  },

  markLiveNavigated: (requestId) => {
    set((state) => ({ liveNavigatedIds: { ...state.liveNavigatedIds, [requestId]: true } }));
  },

  flash: (message) => {
    set({ toast: message });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      set({ toast: null });
    }, 2400);
  },

  toggleSubscription: (containerId) => {
    const subscribed = !get().subscriptions[containerId];
    set((state) => ({ subscriptions: { ...state.subscriptions, [containerId]: subscribed } }));
    get().flash(subscribed ? 'You will get alerts for every milestone' : 'Alerts turned off');
  },

  submitTrack: (raw, onSingleResolved, selectedShippingLine) => {
    const all = raw.trim().toUpperCase();
    if (!all) {
      set({ trackError: 'Enter a container, bill of lading or booking number to start.', trackFix: null });
      return null;
    }
    const tokens = all
      .split(/[\s,;]+/)
      .map((t) => t.replace(/-/g, ''))
      .filter(Boolean);
    const good: string[] = [];
    const bad: Array<{ t: string; fix: string | null }> = [];
    tokens.forEach((t) => {
      if (/^[A-Z]{4}\d{7}$/.test(t)) {
        const want = checkDigit(t.slice(0, 10));
        if (want !== Number(t[10])) bad.push({ t, fix: t.slice(0, 10) + String(want) });
        else good.push(t);
      } else if (/^[A-Z]{3,4}[A-Z0-9]{6,15}$/.test(t)) good.push(t);
      else bad.push({ t, fix: null });
    });

    if (!good.length) {
      const b = bad[0]!;
      set({
        trackFix: b.fix,
        trackError: b.fix
          ? `${b.t} fails its ISO 6346 check digit — the last digit should be ${b.fix[10]}. We caught this before spending a carrier lookup.`
          : `"${b.t}" is not a container, bill of lading or booking number. Container numbers are 4 letters + 7 digits, e.g. MSCU7314020.`,
      });
      return null;
    }

    const stamp = Date.now();
    const newReqs: TrackingRequest[] = good.map((t, i) => {
      const hit = CONTAINERS.find((c) => c.no.replace(/\s/g, '') === t || c.bl === t || c.bkg === t);
      const carrierName = OWNER[t.slice(0, 4)] || null;
      // An explicitly-picked carrier always wins over the owner-prefix
      // guess — that is the entire point of offering the picker: BMOU's
      // prefix guesses CMA CGM, but a real BMOU-prefixed box can genuinely
      // be MSC's (confirmed against the live API), so a user who already
      // knows the real carrier gets an exact query, not a guess that might
      // come back empty under the wrong shipping_line.
      if (!hit && selectedShippingLine) {
        return { id: `r${stamp}${i}`, no: t, state: 'live', cid: null, carrier: carrierName, shippingLine: selectedShippingLine, when: 'Just now' };
      }
      // No sample match, but a real carrier we can actually query live —
      // resolves via a real JSONCargo call (LiveRequestCard), not the
      // simulated timer below, which only ever produces sample data.
      if (!hit && carrierName && shippingLineForCarrierName(carrierName)) {
        return { id: `r${stamp}${i}`, no: t, state: 'live', cid: null, carrier: carrierName, when: 'Just now' };
      }
      return {
        id: `r${stamp}${i}`,
        no: t,
        state: 'search',
        cid: hit ? hit.id : null,
        carrier: carrierName,
        when: 'Just now',
      };
    });

    set((state) => ({ reqs: newReqs.concat(state.reqs), trackError: null, trackFix: null }));
    if (bad.length) {
      get().flash(`Skipped ${bad.length} number${bad.length > 1 ? 's' : ''} that failed validation`);
    }

    const simulated = newReqs.filter((r) => r.state === 'search');
    clearTimeout(resolveTimer);
    resolveTimer = setTimeout(() => {
      const ids = new Map(simulated.map((r) => [r.id, r.cid] as const));
      set((state) => ({
        reqs: state.reqs.map((r) => (ids.has(r.id) ? { ...r, state: ids.get(r.id) ? 'ok' : 'fail' } : r)),
      }));
      const wins = simulated.filter((r) => r.cid);
      if (wins.length === 1) {
        onSingleResolved(wins[0]!.cid!);
        get().flash(`Now tracking ${wins[0]!.no} — alerts are on`);
      } else if (wins.length > 1) {
        get().flash(`Now tracking ${wins.length} containers`);
      }
    }, 1600);

    return { skippedCount: bad.length };
  },
}));

export const useTrackingReqs = (): TrackingRequest[] => useTrackingStore((s) => s.reqs);
export const useTrackError = (): string | null => useTrackingStore((s) => s.trackError);
export const useTrackFix = (): string | null => useTrackingStore((s) => s.trackFix);
export const useTrackingToast = (): string | null => useTrackingStore((s) => s.toast);
export const useIsSubscribed = (containerId: string): boolean =>
  useTrackingStore((s) => !!s.subscriptions[containerId]);
