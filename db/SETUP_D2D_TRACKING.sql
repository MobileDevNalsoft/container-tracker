-- ============================================================================
-- SETUP_D2D_TRACKING.sql -- one-time setup for hourly door-to-door tracking
-- ----------------------------------------------------------------------------
-- Run once per environment, BEFORE the first Track press. Replace every
-- <PLACEHOLDER>. Nothing in here is re-run by the procedures.
--
-- DEPLOY ORDER (whole feature):
--   1. this file (sections A-B)
--   2. XX_OTM_LIVE_TRACKING_PAYLOAD.sql   (shared payload builder)
--   3. XX_OTM_SEND_TRACKING_EVENT.sql     (shared OTM post + log)
--   4. XX_OTM_POST_D2D_TRACKING_EVENT.sql -- after putting the JSONCargo API key
--      into its c_jsoncargo_api_key constant
--   5. XX_OTM_START_D2D_TRACKING.sql
--   6. ORDS_START_D2D_TRACKING.sql
--   Optional, for backfilling shipments with mock events:
--   7. XX_OTM_PLACE_NAME.sql              (sea / nearest-place names)
--   8. XX_OTM_MOCK_VOYAGE_EVENTS.sql      (run it via MOCK_VOYAGE_EXAMPLE.sql or
--                                          MOCK_VOYAGE_MUNDRA_JEDDAH.sql)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- A. CREATE JOB -- as a DBA. XX_OTM_START_D2D_TRACKING creates one scheduler
--    job per tracked shipment.
-- ---------------------------------------------------------------------------
-- grant create job to <OWNING_SCHEMA>;


-- ---------------------------------------------------------------------------
-- B. Network ACL for api.jsoncargo.com -- as a DBA (ADMIN on Autonomous).
--    Grant it to the SAME principal that already reaches the OTM host; find it:
--      select host, principal, privilege from dba_host_aces
--       where host like '%otmgtm%';
--    (usually the APEX_nnnnnn schema, since apex_web_service makes the call).
-- ---------------------------------------------------------------------------
-- begin
--    dbms_network_acl_admin.append_host_ace(
--       host => 'api.jsoncargo.com',
--       ace  => xs$ace_type(
--                  privilege_list => xs$name_list('http'),
--                  principal_name => '<PRINCIPAL_FROM_QUERY_ABOVE>',
--                  principal_type => xs_acl.ptype_db));
-- end;
-- /


-- ---------------------------------------------------------------------------
-- OPTIONAL config (XXOTM_APP_CONFIG), all with working defaults:
--   APEX_WORKSPACE      only if the schema belongs to more than one workspace;
--                       the job otherwise looks it up from the schema (needed
--                       for the OTM_API_AUTH credential).
--   JSONCARGO_BASE_URL  default https://api.jsoncargo.com/api/v1
--   OTM_BASE_URL        existing key; the OTM trackingEvents host.
-- ---------------------------------------------------------------------------
-- insert into xxotm_app_config (config_key, config_value) values ('APEX_WORKSPACE', '<APEX_WORKSPACE>');
-- commit;


-- ---------------------------------------------------------------------------
-- SMOKE TEST -- one run by hand, outside the scheduler, then check the log:
-- ---------------------------------------------------------------------------
-- set serveroutput on
-- exec xx_otm_post_d2d_tracking_event('SH20260930-0009', 'MSCU3486464', 'MSC');
-- select creation_date, request_payload, response_payload_clob
--   from xx_ws_payloads_t
--  where interface_doc_type = 'LIVE_TRACKING'
--    and interface_doc_number = 'SH20260930-0009'
--  order by creation_date desc
--  fetch first 5 rows only;
