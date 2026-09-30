// The one place that talks to the ORDS shipments endpoint. Like
// jsoncargo.api.ts, not a `BaseApiService` subclass — see otm-client.ts.
import { isAxiosError } from 'axios';
import { ApiError, asApiError } from '@/shared/api/api-error';
import { otmClient } from './otm-client';
import type { JsonCargoShippingLine } from './jsoncargo.types';
import { toOtmShipment, toTrackingJob } from './otm-shipments.transformers';
import type { OtmShipment, TrackingJob } from './otm-shipments.transformers';
import type { OtmDoorToDoorShipmentDto, OtmEnvelope, OtmStartTrackingRequestDto, OtmTrackingJobDto } from './otm-shipments.types';

export interface OtmRequestOptions {
  signal?: AbortSignal;
}

/** Reads the envelope's `response_code`, since ORDS answers HTTP 200 either
 * way. A 404 is "nothing found", an empty list rather than an error — the
 * same distinction the procedure itself draws. */
function unwrapOtmList<T>(body: unknown): T[] {
  if (!body || typeof body !== 'object') {
    throw new ApiError({ kind: 'unknown', message: 'The shipments service returned an unexpected response.' });
  }
  const { response_code: code, response_message: message, data } = body as OtmEnvelope<T[]>;
  if (code === 200) return Array.isArray(data) ? data : [];
  if (code === 404) return [];
  throw new ApiError({ kind: 'server', status: code ?? 500, message: message ?? 'The shipments service had a problem.' });
}

/** The single-object counterpart of `unwrapOtmList`: anything but 200 is an
 * error, carrying the procedure's own message — its 400/404 texts are written
 * for the user ("... is not a door-to-door shipment"). */
function unwrapOtmObject<T>(body: unknown): T {
  if (!body || typeof body !== 'object') {
    throw new ApiError({ kind: 'unknown', message: 'The shipments service returned an unexpected response.' });
  }
  const { response_code: code, response_message: message, data } = body as OtmEnvelope<T>;
  if (code === 200 && data && typeof data === 'object') return data;
  const text = message ?? 'The shipments service had a problem.';
  if (code === 400) throw new ApiError({ kind: 'validation', status: 400, message: text, fields: {} });
  if (code === 404) throw new ApiError({ kind: 'notFound', status: 404, message: text });
  throw new ApiError({ kind: 'server', status: code ?? 500, message: text });
}

/** HTTP-level failures, which come from ORDS itself or from the proxy — not
 * from the procedure. The two statuses that mean "deployment isn't finished"
 * get messages that say so; the shared mapper's defaults ("your session has
 * expired") would point at the wrong thing. */
function asOtmApiError(error: unknown): ApiError {
  const mapped = asApiError(error);
  if (!isAxiosError(error)) return mapped;
  const proxyMessage = (error.response?.data as { error?: { message?: string } } | undefined)?.error?.message;
  if (proxyMessage) return new ApiError({ ...mapped.detail, message: proxyMessage });
  if (error.response?.status === 401) {
    return new ApiError({ ...mapped.detail, message: 'ORDS refused the request as unauthorized — the zamil_otm module may require credentials.' });
  }
  if (error.response?.status === 404) {
    return new ApiError({ ...mapped.detail, message: 'getDoorToDoorShipments is not deployed on ORDS yet — run db/ORDS_GET_DOOR_TO_DOOR_SHIPMENTS.sql.' });
  }
  return mapped;
}

/** Every door-to-door shipment, newest first. */
export async function getDoorToDoorShipments(options: OtmRequestOptions = {}): Promise<OtmShipment[]> {
  try {
    const response = await otmClient.get<unknown>('/getDoorToDoorShipments', { signal: options.signal });
    return unwrapOtmList<OtmDoorToDoorShipmentDto>(response.data).map(toOtmShipment);
  } catch (error) {
    throw asOtmApiError(error);
  }
}

export interface StartTrackingInput {
  shipmentNbr: string;
  containerNbr: string;
  shippingLine: JsonCargoShippingLine;
}

/** Starts the shipment's hourly OTM tracking job (24 runs over 24 hours), or
 * reports the one already running. The container is re-checked server-side
 * against OTM, so a stale list can't start tracking the wrong box. */
export async function startDoorToDoorTracking(input: StartTrackingInput, options: OtmRequestOptions = {}): Promise<TrackingJob> {
  const body: OtmStartTrackingRequestDto = {
    shipment_nbr: input.shipmentNbr,
    container_nbr: input.containerNbr,
    shipping_line: input.shippingLine,
  };
  try {
    const response = await otmClient.post<unknown>('/startDoorToDoorTracking', body, { signal: options.signal });
    return toTrackingJob(unwrapOtmObject<OtmTrackingJobDto>(response.data), input.shipmentNbr);
  } catch (error) {
    throw asOtmApiError(error);
  }
}
