// Wire shapes for Naqleen's ORDS endpoints, as printed by the PL/SQL behind
// them (db/XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS.sql).

/** The envelope every ORDS procedure prints. HTTP status is 200 even when
 * the call failed — `response_code` carries the real outcome: 200 success,
 * 404 nothing found (`data` is []), 500 server error. */
export interface OtmEnvelope<T> {
  response_code?: number;
  response_message?: string;
  data?: T;
}

/** One row of GET getDoorToDoorShipments. Every field is optional: the
 * procedure omits null columns rather than writing `null`. Numeric columns are
 * typed number-or-string because apex_json writes whatever type the column
 * is, and the sync table's types aren't under this app's control. */
export interface OtmDoorToDoorShipmentDto {
  shipment_nbr?: string;
  shipment_name?: string;
  shipment_type?: string;
  bu_type?: string;
  ob_type?: string;
  booking_nbr?: string;
  customer_name?: string;
  customer_short_name?: string;
  service_provider?: string;
  container_nbr?: string;
  container_type?: string;
  seal_nbr?: string;
  liner_name?: string;
  voyage_nbr?: string;
  source_location?: string;
  dest_location?: string;
  num_stops?: number | string;
  start_time?: string;
  end_time?: string;
  loaded_distance?: number | string;
  loaded_distance_uom?: string;
  total_weight?: number | string;
  total_weight_uom?: string;
  total_volume?: number | string;
  total_volume_uom?: string;
  package_count?: number | string;
  packaged_item?: string;
  trip_status?: string;
  load_status?: string;
  truck_nbr?: string;
  driver_name?: string;
  latest_event_type?: string;
  latest_event_date?: string;
  insert_date?: string;
  update_date?: string;
}

/** Request body of POST startDoorToDoorTracking. */
export interface OtmStartTrackingRequestDto {
  shipment_nbr: string;
  container_nbr: string;
  shipping_line: string;
}

/** `data` of POST startDoorToDoorTracking (db/XX_OTM_START_D2D_TRACKING.sql):
 * the hourly job the call started, or the one already running. */
export interface OtmTrackingJobDto {
  job_name?: string;
  shipment_nbr?: string;
  container_nbr?: string;
  shipping_line?: string;
  already_running?: boolean;
  carrier_changed?: boolean;
  runs_total?: number;
  runs_done?: number;
  next_run?: string;
  ends_at?: string;
}
