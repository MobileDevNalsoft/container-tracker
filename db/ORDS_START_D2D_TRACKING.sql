-- ============================================================================
-- ORDS_START_D2D_TRACKING.sql
-- ----------------------------------------------------------------------------
-- POST <zamil_otm module base>/startDoorToDoorTracking
--      Content-Type: application/json
--      { "shipment_nbr": "...", "container_nbr": "...", "shipping_line": "MSC" }
--
-- Deploy AFTER XX_OTM_POST_D2D_TRACKING_EVENT.sql and XX_OTM_START_D2D_TRACKING.sql.
--
-- Adds ONE template and ONE handler to the existing zamil_otm module, like
-- ORDS_GET_DOOR_TO_DOOR_SHIPMENTS.sql. Deliberately no ords.define_module:
-- redefining the module drops every other handler already on it.
--
-- BINDS: :body -- the raw request BLOB, the same way the other POST handlers
--   (sendMessage, updateCurrentLocation) receive theirs.
-- ============================================================================
begin
   ords.define_template(
      p_module_name => 'zamil_otm',
      p_pattern     => 'startDoorToDoorTracking',
      p_priority    => 0,
      p_etag_type   => 'HASH',
      p_etag_query  => null,
      p_comments    => 'Starts 24h of hourly OTM tracking events for a door-to-door shipment'
   );

   ords.define_handler(
      p_module_name    => 'zamil_otm',
      p_pattern        => 'startDoorToDoorTracking',
      p_method         => 'POST',
      p_source_type    => 'plsql/block',
      p_items_per_page => 0,
      p_mimes_allowed  => 'application/json',
      p_comments       => null,
      p_source         => 'BEGIN XX_OTM_START_D2D_TRACKING(p_body => :body); END;'
   );

   commit;
end;
/
