-- ============================================================================
-- OBJECT   : XX_OTM_SEND_TRACKING_EVENT
-- PURPOSE  : POSTs one tracking-event body to OTM and logs the call to
--            XX_WS_PAYLOADS_T. Shared by the hourly job
--            (XX_OTM_POST_D2D_TRACKING_EVENT) and the voyage mock
--            (XX_OTM_MOCK_VOYAGE_EVENTS).
-- ----------------------------------------------------------------------------
-- LOG ROW (XX_WS_PAYLOADS_T): INTERFACE_DOC_TYPE = 'LIVE_TRACKING',
--   INTERFACE_DOC_NUMBER = the shipment number, so one shipment's events can be
--   pulled up with  where interface_doc_number = 'SH20260930-0005'.
--
-- NEVER RAISES for an HTTP failure: it reports through x_http_status (NULL when
-- the request never got an answer, with the underlying reason in x_response)
-- and leaves the caller to decide -- the hourly job fails its run, the mock
-- counts the failure and carries on with the next event.
--
-- WORKSPACE: OTM_API_AUTH is an APEX web credential, resolved per workspace,
--   and neither a scheduler job nor a SQL Developer session has an APEX
--   session. The workspace comes from config APEX_WORKSPACE, else from the
--   schema's own workspace.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE PROCEDURE XX_OTM_SEND_TRACKING_EVENT (
   p_request     in  clob,
   p_doc_number  in  varchar2,   -- the shipment number, for the log row
   x_http_status out number,
   x_response    out clob
) as
   -- Created Date : 01-Oct-2026
   c_otm_crd     constant varchar2(50) := 'OTM_API_AUTH';
   c_doc_type    constant varchar2(50) := 'LIVE_TRACKING';
   l_otm_url     varchar2(500);
   l_workspace   varchar2(255);
   l_detail      varchar2(4000);
begin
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

   l_otm_url := rtrim(xxotm_get_cfg('OTM_BASE_URL', 'https://otmgtm-naqleen.otmgtm.me-jeddah-1.ocs.oraclecloud.com:443'), '/')
                || '/logisticsRestApi/resources-int/v2/trackingEvents';

   apex_web_service.g_request_headers.delete;
   apex_web_service.g_request_headers(1).name  := 'Content-Type';
   apex_web_service.g_request_headers(1).value := 'application/json';
   begin
      x_response := apex_web_service.make_rest_request(
         p_url                  => l_otm_url,
         p_http_method          => 'POST',
         p_credential_static_id => c_otm_crd,
         p_body                 => p_request,
         p_wallet_path          => xxotm_get_cfg('WALLET_PATH')
      );
      x_http_status := apex_web_service.g_status_code;
   exception
      when others then
         -- ORA-29273 is only UTL_HTTP's wrapper; the real reason (ACL,
         -- certificate, timeout) is beneath it.
         begin
            l_detail := utl_http.get_detailed_sqlerrm;
         exception
            when others then
               l_detail := null;
         end;
         x_response    := 'OTM POST trackingEvents failed: ' || nvl(l_detail, sqlerrm) || ' | '
                          || replace(dbms_utility.format_error_stack, chr(10), ' ');
         x_http_status := null;
   end;

   -- Logged either way -- it is the only record of what OTM was sent.
   insert into xx_ws_payloads_t (
      interface_doc_type,
      interface_doc_number,
      request_payload,
      response_payload_clob,
      creation_date,
      payload_id
   ) values (
      c_doc_type,
      substr(p_doc_number, 1, 300),
      p_request,
      x_response,
      sysdate,
      xx_payload_seq.nextval
   );
   commit;
end xx_otm_send_tracking_event;
/
