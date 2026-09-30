import { useMutation, useQuery } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import { getDoorToDoorShipments, startDoorToDoorTracking } from './otm-shipments.api';
import type { StartTrackingInput } from './otm-shipments.api';
import type { OtmShipment, TrackingJob } from './otm-shipments.transformers';

export const doorToDoorShipmentsQueryKey = ['otm', 'shipments', 'door-to-door'] as const;

/** The whole door-to-door list in one request (the procedure has no
 * paging); the table searches it client-side. 60s stale matches how far
 * behind OTM the sync table can be anyway. */
export function useDoorToDoorShipments(): UseQueryResult<OtmShipment[]> {
  return useQuery({
    queryKey: doorToDoorShipmentsQueryKey,
    queryFn: ({ signal }) => getDoorToDoorShipments({ signal }),
    staleTime: 60_000,
  });
}

export interface StartTrackingCallbacks {
  onSuccess?: (job: TrackingJob) => void;
  onError?: (error: Error) => void;
}

/** POST startDoorToDoorTracking. The callbacks are MUTATION-level options
 * (not per-`mutate` ones) on purpose: they still run after the calling
 * component unmounts — and the Track button unmounts the instant it navigates
 * to the live tracking screen. Never retried (the app-wide mutation default):
 * the server makes a repeat press harmless anyway. */
export function useStartDoorToDoorTracking(callbacks: StartTrackingCallbacks = {}): UseMutationResult<TrackingJob, Error, StartTrackingInput> {
  return useMutation({
    mutationFn: (input: StartTrackingInput) => startDoorToDoorTracking(input),
    onSuccess: callbacks.onSuccess,
    onError: callbacks.onError,
  });
}
