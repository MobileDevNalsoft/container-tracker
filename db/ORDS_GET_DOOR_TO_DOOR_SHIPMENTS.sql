-- ============================================================================
-- ORDS_GET_DOOR_TO_DOOR_SHIPMENTS.sql
-- ----------------------------------------------------------------------------
-- GET <zamil_otm module base>/getDoorToDoorShipments?searchText=<optional>
--
-- Deploy AFTER XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS.sql, as the schema that owns
-- the procedure.
--
-- Adds ONE template and ONE handler to the existing zamil_otm module.
-- Deliberately no ords.define_module here: redefining the module drops every
-- other handler already on it.
--
-- BINDS: :searchText only (optional). No user and no location -- the
--   procedure is not scoped by either.
-- ============================================================================
begin
   ords.define_template(
      p_module_name => 'zamil_otm',
      p_pattern     => 'getDoorToDoorShipments',
      p_priority    => 0,
      p_etag_type   => 'HASH',
      p_etag_query  => null,
      p_comments    => 'Door-to-door shipments for the container-tracker Shipments table'
   );

   ords.define_handler(
      p_module_name    => 'zamil_otm',
      p_pattern        => 'getDoorToDoorShipments',
      p_method         => 'GET',
      p_source_type    => 'plsql/block',
      p_items_per_page => 0,
      p_mimes_allowed  => 'application/json',
      p_comments       => null,
      p_source         => 'BEGIN XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS(p_search_text => :searchText); END;'
   );

   commit;
end;
/
