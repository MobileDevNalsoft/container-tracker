-- ============================================================================
-- OBJECT   : XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS
-- PURPOSE  : Door-to-door shipments for the container-tracker web app's
--            Shipments table, read from the synced XXOTM_SHIPMENTS_T.
-- ENDPOINT : GET <zamil_otm module base>/getDoorToDoorShipments?searchText=<optional>
--            Handler: ORDS_GET_DOOR_TO_DOOR_SHIPMENTS.sql (deploy after this).
-- ----------------------------------------------------------------------------
-- Modelled on XX_OTM_GET_STUFFING_SHIPMENTS (response envelope) and
-- XX_OTM_GET_TASK_ASSIGNMENT_SHIPMENTS (reads the local sync table instead of
-- calling the OTM API per request -- so data is up to one sync cycle stale).
--
-- NOT SCOPED: no user and no location. Every DOOR_TO_DOOR shipment in
--   XXOTM_SHIPMENTS_T is returned, across all sites.
--
-- RESPONSE (same envelope as the other endpoints; HTTP status is always 200):
--   { "response_code"   : 200 | 404 | 500,
--     "response_message": "...",
--     "data"            : [ { "shipment_nbr": ..., ... }, ... ] }
--   200  one or more shipments
--   404  no door-to-door shipments -- "data" is an empty array
--   500  unexpected error -- "data" is an empty array
--   Null columns are omitted from each row (apex_json.write's default), so
--   every field is optional to a client.
--
-- DATES: start_time / end_time / insert_date / update_date are written through
--   apex_json.write's overload for the column's own type (TIMESTAMP WITH TIME
--   ZONE, DATE or text), so the output does not depend on how the sync stores
--   them. latest_event_date is text in XXOTM_TRACKING_EVENTS_T and passes
--   through as-is.
--
-- NO PAGINATION, same as the task-assignment list: the complete result set in
--   one response, written through xxotm_print_clob() in chunks (htp.prn alone
--   truncates a large CLOB).
--
-- SUGGESTED INDEXES (not created here):
--   XXOTM_SHIPMENTS_T       (SHIPMENT_NAME)
--   XXOTM_TRACKING_EVENTS_T (SHIPMENT_NBR, EVENT_TYPE)
--
-- VERIFY in SQL Developer / SQL*Plus -- the output goes through htp.prn, so
--   initialise OWA first and dump its buffer to DBMS_OUTPUT afterwards:
--     set serveroutput on
--     declare
--        l_names  owa.vc_arr;
--        l_values owa.vc_arr;
--     begin
--        owa.init_cgi_env(0, l_names, l_values);
--        xx_otm_get_door_to_door_shipments;   -- or ('MSCU') to search
--        owa_util.showpage;
--     end;
--     /
--   or through ORDS:
--     curl -u <ords user> "<zamil_otm module base>/getDoorToDoorShipments"
--   Expect response_code 200 (or 404 when there are none), and every row's
--   shipment_name = DOOR_TO_DOOR.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE PROCEDURE XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS (
   p_search_text in varchar2 default null
) as
   -- Assigned after BEGIN, never as an initialiser: an exception raised by a
   -- DECLARE-section initialiser escapes this block's own handler, so ORDS
   -- would return a raw Oracle stack instead of the JSON envelope.
   l_search   varchar2(200);

   -- Created Date : 30-Sep-2026
   -- Description  : Door-to-door shipments for the container-tracker web app,
   --                with each shipment's latest tracking event.

   -- The cursor reads l_search, which is assigned after BEGIN. That is safe:
   -- a cursor's variables are bound when it is OPENed.
   cursor c_shipments is
   select replace(s.shipment_xid, 'NAQLEEN.', '')              as shipment_nbr,
          s.shipment_name,
          s.shipment_type_gid,
          s.bu_type,
          s.ob_type,
          s.cont_no,
          -- CONTAINER_TYPE is often not synced; the plan's first equipment group
          -- (20GP, 40HC, ...) is the same fact.
          nvl(s.container_type, s.first_equipment_group_gid)  as container_type,
          s.seal_number,
          s.booking_id,
          s.customer_name,
          s.cust_short_name,
          s.liner_name,
          s.voyage_no,
          s.serv_prov,
          s.source_location,
          s.dest_location,
          s.num_stops,
          s.start_time,
          s.end_time,
          s.loaded_distance_value,
          s.loaded_distance_unit,
          s.total_weight_value,
          s.total_weight_unit,
          s.total_volume_value,
          s.total_volume_unit,
          s.total_item_package_count,
          s.sole_packaged_item,
          s.trip_status,
          s.load_status,
          -- TRUCK_3PL / DRIVER_3PL only. POWER_UNIT is deliberately NOT used as
          -- a truck fallback anywhere in this schema.
          s.truck_3pl                                          as truck_nbr,
          s.driver_3pl                                         as driver_name,
          le.event_type                                        as latest_event_type,
          le.event_date                                        as latest_event_date,
          s.insert_date,
          s.update_date
     from xxotm_shipments_t s
     -- Latest milestone per shipment. Writers store the shipment number both
     -- with and without the NAQLEEN. prefix, so match either; the IN-list can
     -- still use an index on SHIPMENT_NBR. EVENT_DATE is text: ordered on its
     -- first 19 characters, and EVENT_TYPE normalised to spaces, exactly as
     -- V_YARD_BACKLOG does (the codebase carries both GATE_IN and GATE IN).
     outer apply (
      select replace(upper(e.event_type), '_', ' ') as event_type,
             e.event_date
        from xxotm_tracking_events_t e
       where e.shipment_nbr in ( s.shipment_xid,
                                 replace(s.shipment_xid, 'NAQLEEN.', '') )
       order by substr(e.event_date, 1, 19) desc
       fetch first 1 row only
   ) le
    where s.shipment_name = 'DOOR_TO_DOOR'
        -- One box searches every identifier a user is likely to paste.
      and ( l_search is null
         or instr(upper(s.shipment_xid), l_search) > 0
         or instr(upper(s.cont_no), l_search) > 0
         or instr(upper(s.booking_id), l_search) > 0
         or instr(upper(s.customer_name), l_search) > 0 )
      -- Newest first, then shipment_xid so the order is total rather than
      -- merely partial when several rows share an update_date.
    order by s.update_date desc nulls last,
             s.shipment_xid;

   type t_shipment_tab is table of c_shipments%rowtype;
   l_shipments t_shipment_tab;
begin
   -- trim() of an all-blank string is NULL in Oracle, which the cursor reads as
   -- "no search filter".
   l_search := upper(trim(p_search_text));

   -- Collected first, like the stuffing list, so the envelope can say 200 or
   -- 404 before the rows are written.
   open c_shipments;
   fetch c_shipments bulk collect into l_shipments;
   close c_shipments;
   dbms_output.put_line('[DEBUG] Door-to-door shipments found: ' || l_shipments.count);

   apex_json.initialize_clob_output;
   apex_json.open_object;

   if l_shipments.count > 0 then
      apex_json.write('response_code', 200);
      apex_json.write('response_message', 'Success');
      apex_json.open_array('data');
      for i in 1..l_shipments.count loop
         apex_json.open_object;
         -- Shipment
         apex_json.write('shipment_nbr',       l_shipments(i).shipment_nbr);
         apex_json.write('shipment_name',      l_shipments(i).shipment_name);
         apex_json.write('shipment_type',      l_shipments(i).shipment_type_gid);
         apex_json.write('bu_type',            l_shipments(i).bu_type);
         apex_json.write('ob_type',            l_shipments(i).ob_type);
         apex_json.write('booking_nbr',        l_shipments(i).booking_id);
         apex_json.write('customer_name',      l_shipments(i).customer_name);
         apex_json.write('customer_short_name', l_shipments(i).cust_short_name);
         apex_json.write('service_provider',   l_shipments(i).serv_prov);
         -- Container
         apex_json.write('container_nbr',      l_shipments(i).cont_no);
         apex_json.write('container_type',     l_shipments(i).container_type);
         apex_json.write('seal_nbr',           l_shipments(i).seal_number);
         apex_json.write('liner_name',         l_shipments(i).liner_name);
         apex_json.write('voyage_nbr',         l_shipments(i).voyage_no);
         -- Route and schedule
         apex_json.write('source_location',    l_shipments(i).source_location);
         apex_json.write('dest_location',      l_shipments(i).dest_location);
         apex_json.write('num_stops',          l_shipments(i).num_stops);
         apex_json.write('start_time',         l_shipments(i).start_time);
         apex_json.write('end_time',           l_shipments(i).end_time);
         apex_json.write('loaded_distance',    l_shipments(i).loaded_distance_value);
         apex_json.write('loaded_distance_uom', l_shipments(i).loaded_distance_unit);
         -- Cargo
         apex_json.write('total_weight',       l_shipments(i).total_weight_value);
         apex_json.write('total_weight_uom',   l_shipments(i).total_weight_unit);
         apex_json.write('total_volume',       l_shipments(i).total_volume_value);
         apex_json.write('total_volume_uom',   l_shipments(i).total_volume_unit);
         apex_json.write('package_count',      l_shipments(i).total_item_package_count);
         apex_json.write('packaged_item',      l_shipments(i).sole_packaged_item);
         -- Execution
         apex_json.write('trip_status',        l_shipments(i).trip_status);
         apex_json.write('load_status',        l_shipments(i).load_status);
         apex_json.write('truck_nbr',          l_shipments(i).truck_nbr);
         apex_json.write('driver_name',        l_shipments(i).driver_name);
         apex_json.write('latest_event_type',  l_shipments(i).latest_event_type);
         apex_json.write('latest_event_date',  l_shipments(i).latest_event_date);
         apex_json.write('insert_date',        l_shipments(i).insert_date);
         apex_json.write('update_date',        l_shipments(i).update_date);
         apex_json.close_object;
      end loop;
      apex_json.close_array;
   else
      apex_json.write('response_code', 404);
      apex_json.write('response_message', 'No door-to-door shipments found');
      apex_json.open_array('data');
      apex_json.close_array;
   end if;

   apex_json.close_object;
   xxotm_print_clob(apex_json.get_clob_output);
   apex_json.free_output;
exception
   when others then
      if c_shipments%isopen then
         close c_shipments;
      end if;
      dbms_output.put_line('[ERROR] XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS: ' || sqlerrm);
      apex_json.free_output;
      apex_json.initialize_clob_output;
      apex_json.open_object;
      apex_json.write('response_code', 500);
      apex_json.write('response_message', 'Error: ' || sqlerrm);
      apex_json.open_array('data');
      apex_json.close_array;
      apex_json.close_object;
      xxotm_print_clob(apex_json.get_clob_output);
      apex_json.free_output;
end xx_otm_get_door_to_door_shipments;
/
