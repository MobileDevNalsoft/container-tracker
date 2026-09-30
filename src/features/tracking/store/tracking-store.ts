// Client state for the tracking feature: the Track page's "Recently tracked"
// list, per-container alert subscriptions, and the toast.
//
// Only the recently-tracked list is persisted — to this browser's
// localStorage, through the app's best-effort KeyValueStore (a private window
// or blocked storage just starts empty). Everything else is session state:
// which cards should look themselves up right now, which one opens its live
// screen when that lookup lands, the search error, the toast.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { localStorageStore } from '@/shared/storage/local-storage-store';
import { StorageKeys } from '@/shared/storage/storage-keys';
import { OWNER } from '../domain/constants';
import { checkDigit } from '../domain/format';
import { shippingLineForCarrierName } from '../api/jsoncargo.types';
import type { TrackedContainer, TrackedSnapshot } from '../domain/types';

/** How many containers the list keeps; the oldest drop off. */
export const MAX_TRACKED = 12;

export interface TrackContainerInput {
  no: string;
  shippingLine: string | null;
  lineSource: TrackedContainer['lineSource'];
  shipment?: TrackedContainer['shipment'];
}

interface TrackingState {
  tracked: TrackedContainer[];
  /** Containers that should look up live status now (fresh searches, a
   * carrier change, Refresh). Session only: a saved card never spends a
   * JSONCargo call just because the page was opened. */
  lookupNos: Record<string, true>;
  /** The one container whose live screen opens as soon as its lookup
   * succeeds — set by a single-number search, cleared once it opens. */
  autoOpenNo: string | null;
  trackError: string | null;
  trackFix: string | null;
  toast: string | null;
  subscriptions: Record<string, boolean>;
  /** Search-box submit: validates every number, then tracks the valid ones. */
  submitTrack: (raw: string, selectedShippingLine?: string | null) => void;
  /** Adds (or moves to the top) one container — e.g. from the Shipments table. */
  trackContainer: (input: TrackContainerInput) => void;
  setTrackedCarrier: (no: string, shippingLine: string) => void;
  requestLookup: (no: string) => void;
  /** Saves the latest live status for a container already on the list. */
  recordSnapshot: (no: string, snapshot: TrackedSnapshot, shippingLine: string) => void;
  removeTracked: (no: string) => void;
  clearAutoOpen: () => void;
  clearTrackError: () => void;
  flash: (message: string) => void;
  toggleSubscription: (containerId: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function guessedLine(no: string): string | null {
  const owner = OWNER[no.slice(0, 4)];
  return owner ? shippingLineForCarrierName(owner) : null;
}

/** Inserts or refreshes one entry at the top. A deliberate carrier pick beats
 * whatever was saved; a guess never overwrites a carrier already known. */
function upsert(list: TrackedContainer[], input: TrackContainerInput, now: number): TrackedContainer[] {
  const existing = list.find((t) => t.no === input.no);
  const keepExistingLine = !!existing?.shippingLine && input.lineSource === 'guessed';
  const entry: TrackedContainer = {
    ...existing,
    no: input.no,
    shippingLine: keepExistingLine ? existing.shippingLine : (input.shippingLine ?? existing?.shippingLine ?? null),
    lineSource: keepExistingLine ? existing.lineSource : input.lineSource,
    trackedAt: now,
    shipment: input.shipment ?? existing?.shipment,
  };
  return [entry, ...list.filter((t) => t.no !== input.no)].slice(0, MAX_TRACKED);
}

type PersistedTracking = Pick<TrackingState, 'tracked'>;

const storage: PersistStorage<PersistedTracking> = {
  getItem: (name) => localStorageStore.get<StorageValue<PersistedTracking>>(name),
  setItem: (name, value) => {
    localStorageStore.set(name, value);
  },
  removeItem: (name) => {
    localStorageStore.remove(name);
  },
};

/** Storage is outside this app's control (another version, a hand edit), so
 * only well-formed entries survive a reload. */
function sanitize(value: unknown): TrackedContainer[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (t): t is TrackedContainer =>
        !!t && typeof t === 'object' && typeof (t as TrackedContainer).no === 'string' && typeof (t as TrackedContainer).trackedAt === 'number',
    )
    .slice(0, MAX_TRACKED);
}

export const useTrackingStore = create<TrackingState>()(
  persist(
    (set, get) => ({
      tracked: [],
      lookupNos: {},
      autoOpenNo: null,
      trackError: null,
      trackFix: null,
      toast: null,
      subscriptions: {},

      clearTrackError: () => {
        set({ trackError: null, trackFix: null });
      },

      clearAutoOpen: () => {
        set({ autoOpenNo: null });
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

      trackContainer: (input) => {
        set((state) => ({ tracked: upsert(state.tracked, input, Date.now()) }));
      },

      setTrackedCarrier: (no, shippingLine) => {
        set((state) => ({
          tracked: state.tracked.map((t) => (t.no === no ? { ...t, shippingLine, lineSource: 'picked' } : t)),
          lookupNos: { ...state.lookupNos, [no]: true },
        }));
      },

      requestLookup: (no) => {
        set((state) => ({ lookupNos: { ...state.lookupNos, [no]: true } }));
      },

      recordSnapshot: (no, snapshot, shippingLine) => {
        set((state) => {
          if (!state.tracked.some((t) => t.no === no)) return state;
          // The lookup has done its job; revisiting the page shouldn't repeat it.
          const { [no]: _done, ...lookupNos } = state.lookupNos;
          return {
            tracked: state.tracked.map((t) => (t.no === no ? { ...t, snapshot, shippingLine } : t)),
            lookupNos,
          };
        });
      },

      removeTracked: (no) => {
        set((state) => {
          const { [no]: _dropped, ...lookupNos } = state.lookupNos;
          return {
            tracked: state.tracked.filter((t) => t.no !== no),
            lookupNos,
            autoOpenNo: state.autoOpenNo === no ? null : state.autoOpenNo,
          };
        });
      },

      submitTrack: (raw, selectedShippingLine) => {
        const all = raw.trim().toUpperCase();
        if (!all) {
          set({ trackError: 'Enter a container number to start.', trackFix: null });
          return;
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
            else if (!good.includes(t)) good.push(t);
          } else bad.push({ t, fix: null });
        });

        if (!good.length) {
          const b = bad[0]!;
          set({
            trackFix: b.fix,
            trackError: b.fix
              ? `${b.t} fails its ISO 6346 check digit — the last digit should be ${b.fix[10]}. We caught this before spending a carrier lookup.`
              : `"${b.t}" is not a container number. Container numbers are 4 letters + 7 digits, e.g. MSCU3486464 — for a bill of lading, use the Bill of lading tab.`,
          });
          return;
        }

        // Every search is a live JSONCargo lookup. An explicitly picked carrier
        // wins over the owner-prefix guess — BMOU's prefix guesses CMA CGM, but
        // a real BMOU box can be MSC's (confirmed live), and a wrong carrier
        // comes back as an empty record rather than an error.
        const now = Date.now();
        set((state) => {
          let tracked = state.tracked;
          const lookupNos = { ...state.lookupNos };
          // Reversed so the first number typed ends up on top.
          [...good].reverse().forEach((no) => {
            tracked = upsert(
              tracked,
              selectedShippingLine
                ? { no, shippingLine: selectedShippingLine, lineSource: 'picked' }
                : { no, shippingLine: guessedLine(no), lineSource: 'guessed' },
              now,
            );
            lookupNos[no] = true;
          });
          return {
            tracked,
            lookupNos,
            // Only a single-number search jumps straight to the live screen;
            // several numbers stay on the list to compare.
            autoOpenNo: good.length === 1 ? good[0]! : null,
            trackError: null,
            trackFix: null,
          };
        });
        if (bad.length) {
          get().flash(`Skipped ${bad.length} number${bad.length > 1 ? 's' : ''} that failed validation`);
        }
      },
    }),
    {
      name: StorageKeys.recentlyTracked,
      version: 1,
      storage,
      partialize: (state) => ({ tracked: state.tracked }),
      merge: (persisted, current) => ({ ...current, tracked: sanitize((persisted as Partial<PersistedTracking> | undefined)?.tracked) }),
    },
  ),
);

export const useTrackedContainers = (): TrackedContainer[] => useTrackingStore((s) => s.tracked);
export const useTrackError = (): string | null => useTrackingStore((s) => s.trackError);
export const useTrackFix = (): string | null => useTrackingStore((s) => s.trackFix);
export const useTrackingToast = (): string | null => useTrackingStore((s) => s.toast);
export const useIsSubscribed = (containerId: string): boolean =>
  useTrackingStore((s) => !!s.subscriptions[containerId]);
