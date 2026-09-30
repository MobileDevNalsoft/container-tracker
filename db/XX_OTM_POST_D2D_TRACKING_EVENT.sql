-- ============================================================================
-- OBJECT   : XX_OTM_POST_D2D_TRACKING_EVENT
-- PURPOSE  : ONE run of a door-to-door shipment's hourly tracking job: fetch the
--            container's live status from JSONCargo, then post it to OTM as a
--            NAQLEEN.CONTAINER_TRACKING tracking event.
-- CALLED BY: the DBMS_SCHEDULER job XX_OTM_START_D2D_TRACKING creates (once an
--            hour, 24 runs). Not exposed over ORDS.
-- ----------------------------------------------------------------------------
-- WHY THE JOB FETCHES ITS OWN DATA: attributes 11-18 are live values. Re-posting
--   one snapshot taken at click time 24 times would not be tracking, so every run
--   asks JSONCargo afresh -- the same source the web app's live tracking screen
--   reads.
--
-- ATTRIBUTE MAP (JSONCargo field -> OTM tracking event)
--   attribute11  latitude            vessel/basic lat   (vessel runs only)
--   attribute12  longitude           vessel/basic lon   (vessel runs only)
--   attribute13  ETA final dest      eta_final_destination
--   attribute14  ATD origin          atd_origin
--   attribute15  last updated        last_updated, else the time of this run
--   attribute16  last location       last_location
--   attribute17  status              container_status
--   attribute18  last vessel         current_vessel_name, else last_vessel_name
--   Absent values are left out of the payload, as in the original template.
--
-- PAYLOAD: built with JSON_OBJECT_T, so every key and value is properly quoted
--   and escaped. The string-concatenated template this replaces had lost its
--   double quotes in the prod export (see the note on POST_OTM_TRACKING_EVENTS);
--   field names and nesting follow the quotes-intact original.
--
-- QUOTA: each run costs 1 JSONCargo container call, plus 2 more (vessel finder +
--   vessel basic) when the container reports a vessel -- up to 72 calls for a
--   full 24-run job.
--
-- FAILURE: a run that cannot get data, or that OTM rejects, RAISES -- so it
--   shows as FAILED in USER_SCHEDULER_JOB_RUN_DETAILS with the reason, and the
--   next hourly run still happens. A vessel-position failure is not fatal: the
--   event is posted without lat/lon. Every OTM call (accepted or not) is logged
--   to XX_WS_PAYLOADS_T.
--
-- JSONCARGO KEY: held in c_jsoncargo_api_key below and sent as the x-api-key
--   header -- replace the placeholder before compiling. Anyone who can read this
--   procedure's source (USER_SOURCE / ALL_SOURCE) can read the key.
--
-- PREREQUISITES: see SETUP_D2D_TRACKING.sql (CREATE JOB, network ACL for
--   api.jsoncargo.com). OTM_API_AUTH is the existing OTM web credential.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE PROCEDURE XX_OTM_POST_D2D_TRACKING_EVENT (
   p_shipment_nbr  in varchar2,
   p_container_nbr in varchar2,
   p_shipping_line in varchar2
) as
   -- Created Date : 30-Sep-2026
   -- Description  : Hourly door-to-door container tracking -> OTM tracking event.
   c_status_code       constant varchar2(50)  := 'CONTAINER_TRACKING';
   c_otm_crd           constant varchar2(50)  := 'OTM_API_AUTH';
   -- JSONCargo API key. Replace the placeholder with the real key before compiling.
   c_jsoncargo_api_key constant varchar2(200) := '<JSONCARGO_API_KEY>';

   l_jsoncargo_url varchar2(500);
   l_otm_url       varchar2(500);
   l_wallet_path   varchar2(500);
   l_workspace     varchar2(255);
   l_now           varchar2(40);
   l_response      clob;

   -- JSONCargo snapshot
   l_status        varchar2(4000);
   l_eta           varchar2(4000);
   l_atd           varchar2(4000);
   l_last_updated  varchar2(4000);
   l_last_location varchar2(4000);
   l_vessel        varchar2(4000);
   l_lat           varchar2(100);
   l_lon           varchar2(100);
   l_vessel_imo    varchar2(100);
   l_vessel_mmsi   varchar2(100);

   -- OTM event
   l_payload       json_object_t;
   l_event_date    json_object_t;
   l_received_date json_object_t;
   l_request       clob;
   l_otm_status    pls_integer;

   -- ORA-29273 ("HTTP request failed") is only UTL_HTTP's outer wrapper; the
   -- actual reason -- ACL (ORA-24247), certificate (ORA-29024), timeout,
   -- unknown host -- sits beneath it. Surface that, not just the wrapper.
   function http_failure(p_what in varchar2) return varchar2 is
      l_detail varchar2(4000);
   begin
      begin
         l_detail := utl_http.get_detailed_sqlerrm;
      exception
         when others then
            l_detail := null;
      end;
      return substr(p_what || ' failed: '
                    || nvl(l_detail, sqlerrm) || ' | '
                    || replace(dbms_utility.format_error_stack, chr(10), ' '), 1, 2000);
   end http_failure;

   -- GET a JSONCargo path and return the body, raising on any non-200.
   -- g_request_headers is package-global state shared by every call in the
   -- session, so it is reset here and again before the OTM call -- otherwise the
   -- JSONCargo key would ride along to OTM.
   function jsoncargo_get(p_path in varchar2) return clob is
      l_body clob;
   begin
      apex_web_service.g_request_headers.delete;
      apex_web_service.g_request_headers(1).name  := 'Accept';
      apex_web_service.g_request_headers(1).value := 'application/json';
      apex_web_service.g_request_headers(2).name  := 'x-api-key';
      apex_web_service.g_request_headers(2).value := c_jsoncargo_api_key;
      begin
         l_body := apex_web_service.make_rest_request(
            p_url         => l_jsoncargo_url || p_path,
            p_http_method => 'GET',
            p_wallet_path => l_wallet_path
         );
      exception
         when others then
            raise_application_error(-20104, http_failure('JSONCargo GET ' || regexp_replace(p_path, '\?.*$')));
      end;
      if apex_web_service.g_status_code <> 200 then
         raise_application_error(-20101,
            'JSONCargo ' || p_path || ' answered HTTP ' || apex_web_service.g_status_code
            || ': ' || dbms_lob.substr(l_body, 300, 1));
      end if;
      return l_body;
   end jsoncargo_get;
begin
   dbms_output.put_line('[START] XX_OTM_POST_D2D_TRACKING_EVENT - Shipment: ' || p_shipment_nbr
                        || ', Container: ' || p_container_nbr || ', Line: ' || p_shipping_line);

   -- Fail loudly on an undeployed key rather than spending a call on a 401.
   if c_jsoncargo_api_key like '<%>' then
      raise_application_error(-20100,
         'XX_OTM_POST_D2D_TRACKING_EVENT: set c_jsoncargo_api_key to the JSONCargo API key and recompile.');
   end if;

   -- A scheduler job has no APEX session, and apex_web_service resolves the
   -- OTM_API_AUTH web credential per workspace. APEX_WORKSPACE overrides the
   -- lookup when the schema belongs to more than one workspace.
   l_workspace := xxotm_get_cfg('APEX_WORKSPACE');
   if l_workspace is null then
      begin
         select workspace_name
           into l_workspace
           from apex_workspace_schemas
          where schema = sys_context('userenv', 'current_schema')
          fetch first 1 row only;
      exception
         when no_data_found then
            l_workspace := null;   -- the credential call below will say why
      end;
   end if;
   if l_workspace is not null then
      apex_util.set_workspace(p_workspace => l_workspace);
   end if;

   l_jsoncargo_url := rtrim(xxotm_get_cfg('JSONCARGO_BASE_URL', 'https://api.jsoncargo.com/api/v1'), '/');
   l_otm_url       := rtrim(xxotm_get_cfg('OTM_BASE_URL', 'https://otmgtm-naqleen.otmgtm.me-jeddah-1.ocs.oraclecloud.com:443'), '/')
                      || '/logisticsRestApi/resources-int/v2/trackingEvents';
   l_wallet_path   := xxotm_get_cfg('WALLET_PATH');
   l_now           := to_char(sys_extract_utc(systimestamp), 'YYYY-MM-DD"T"HH24:MI:SS.FF6"Z"');

   -- 1. Container status. The trailing slash is REQUIRED: without it JSONCargo
   --    301-redirects and drops the query string, returning the wrong data.
   l_response := jsoncargo_get('/containers/' || apex_util.url_encode(p_container_nbr)
                               || '/?shipping_line=' || apex_util.url_encode(p_shipping_line));
   begin
      select jt.container_status,
             jt.eta_final_destination,
             jt.atd_origin,
             jt.last_updated,
             jt.last_location,
             nvl(jt.current_vessel_name, jt.last_vessel_name)
        into l_status, l_eta, l_atd, l_last_updated, l_last_location, l_vessel
        from json_table(l_response, '$.data'
                columns (
                   container_status      varchar2(4000) path '$.container_status',
                   eta_final_destination varchar2(4000) path '$.eta_final_destination',
                   atd_origin            varchar2(4000) path '$.atd_origin',
                   last_updated          varchar2(4000) path '$.last_updated',
                   last_location         varchar2(4000) path '$.last_location',
                   current_vessel_name   varchar2(4000) path '$.current_vessel_name',
                   last_vessel_name      varchar2(4000) path '$.last_vessel_name'
                )) jt;
   exception
      when no_data_found then
         null;   -- no "data" object; caught by the emptiness check below
   end;

   -- JSONCargo answers 200 with an empty record when the carrier is wrong, so
   -- "nothing at all came back" is a failure worth surfacing, not an event.
   if coalesce(l_status, l_eta, l_atd, l_last_location, l_vessel) is null then
      raise_application_error(-20102,
         'JSONCargo returned no data for ' || p_container_nbr || ' under ' || p_shipping_line
         || ' -- the carrier may be wrong for this container.');
   end if;

   -- 2. Vessel position (name -> IMO/MMSI -> lat/lon). Best effort: the event is
   --    still worth posting without coordinates.
   if l_vessel is not null then
      begin
         l_response := jsoncargo_get('/vessel/finder?name=' || apex_util.url_encode(l_vessel));
         select jt.imo, jt.mmsi
           into l_vessel_imo, l_vessel_mmsi
           from json_table(l_response, '$.data[0]'
                   columns (imo  varchar2(100) path '$.imo',
                            mmsi varchar2(100) path '$.mmsi')) jt;

         if coalesce(l_vessel_imo, l_vessel_mmsi) is not null then
            l_response := jsoncargo_get('/vessel/basic?'
                                        || case when l_vessel_imo is not null
                                                then 'imo=' || apex_util.url_encode(l_vessel_imo)
                                                else 'mmsi=' || apex_util.url_encode(l_vessel_mmsi) end);
            select jt.lat, jt.lon
              into l_lat, l_lon
              from json_table(l_response, '$.data'
                      columns (lat varchar2(100) path '$.lat',
                               lon varchar2(100) path '$.lon')) jt;
         end if;
      exception
         when others then
            dbms_output.put_line('[WARN] Vessel position unavailable for ' || l_vessel || ': ' || sqlerrm);
            l_lat := null;
            l_lon := null;
      end;
   end if;

   -- 3. Build the tracking event.
   l_payload := json_object_t();
   l_payload.put('statusCodeGid', 'NAQLEEN.' || c_status_code);
   l_payload.put('timeZoneGid', 'UTC');
   l_event_date := json_object_t();
   l_event_date.put('value', l_now);
   l_payload.put('eventdate', l_event_date);
   l_received_date := json_object_t();
   l_received_date.put('value', l_now);
   l_payload.put('eventReceivedDate', l_received_date);
   l_payload.put('responsiblePartyGid', 'CARRIER');
   -- REGEXP_REPLACE, not LTRIM: LTRIM's second argument is a character SET, so
   -- ltrim(x, 'NAQLEEN.') would also eat a leading N/A/Q/L/E of the id itself.
   l_payload.put('shipmentGid', 'NAQLEEN.' || trim(regexp_replace(p_shipment_nbr, '^NAQLEEN\.')));
   l_payload.put('domainName', 'NAQLEEN');
   if l_lat is not null then l_payload.put('attribute11', l_lat); end if;
   if l_lon is not null then l_payload.put('attribute12', l_lon); end if;
   if l_eta is not null then l_payload.put('attribute13', l_eta); end if;
   if l_atd is not null then l_payload.put('attribute14', l_atd); end if;
   l_payload.put('attribute15', nvl(l_last_updated, l_now));
   if l_last_location is not null then l_payload.put('attribute16', l_last_location); end if;
   if l_status is not null then l_payload.put('attribute17', l_status); end if;
   if l_vessel is not null then l_payload.put('attribute18', l_vessel); end if;
   l_request := l_payload.to_clob;
   dbms_output.put_line('[DEBUG] Payload: ' || dbms_lob.substr(l_request, 3000, 1));

   -- 4. Post it to OTM.
   apex_web_service.g_request_headers.delete;
   apex_web_service.g_request_headers(1).name  := 'Content-Type';
   apex_web_service.g_request_headers(1).value := 'application/json';
   begin
      l_response := apex_web_service.make_rest_request(
         p_url                  => l_otm_url,
         p_http_method          => 'POST',
         p_credential_static_id => c_otm_crd,
         p_body                 => l_request,
         p_wallet_path          => l_wallet_path
      );
      l_otm_status := apex_web_service.g_status_code;
   exception
      when others then
         l_response   := http_failure('OTM POST trackingEvents');
         l_otm_status := null;
   end;
   dbms_output.put_line('[DEBUG] OTM HTTP status: ' || l_otm_status);

   -- 5. Log the call either way -- it is the only record of what OTM was sent.
      insert into xx_ws_payloads_t (
      INTERFACE_DOC_TYPE,
      INTERFACE_DOC_NUMBER,
      request_payload,
      RESPONSE_PAYLOAD_CLOB,
      creatION_date,
      payload_id
   ) values (
      'NAQLEEN.' || c_status_code,
      l_otm_url,
      l_request,
      l_response,
      sysdate,
      xx_payload_seq.nextval
   );
   commit;

   if l_otm_status is null or l_otm_status not between 200 and 299 then
      raise_application_error(-20103,
         'OTM did not accept the tracking event for ' || p_shipment_nbr
         || ' (HTTP ' || nvl(to_char(l_otm_status), 'none') || '): '
         || dbms_lob.substr(l_response, 500, 1));
   end if;
exception
   when others then
      dbms_output.put_line('[ERROR] XX_OTM_POST_D2D_TRACKING_EVENT: ' || sqlerrm);
      dbms_output.put_line('[ERROR] ' || dbms_utility.format_error_backtrace);
      apex_web_service.g_request_headers.delete;
      -- Re-raised so the scheduler records this run as FAILED, with the reason.
      raise;
end xx_otm_post_d2d_tracking_event;
/
