-- ============================================================================
-- OBJECT   : XX_OTM_START_D2D_TRACKING
-- PURPOSE  : Start hourly tracking for a door-to-door shipment. Called by the
--            container-tracker's live tracking screen (opened from Track in the
--            Shipments table) only once JSONCargo has answered with real data,
--            so shipping_line is a carrier that is known to work.
-- ENDPOINT : POST <zamil_otm module base>/startDoorToDoorTracking
--            Handler: ORDS_START_D2D_TRACKING.sql (deploy after this).
--            Body: { "shipment_nbr": "SH20260930-0009",
--                    "container_nbr": "MSCU3486464",     -- optional cross-check
--                    "shipping_line": "MSC" }            -- JSONCargo carrier
-- ----------------------------------------------------------------------------
-- WHAT IT DOES: creates one DBMS_SCHEDULER job for the shipment that runs
--   XX_OTM_POST_D2D_TRACKING_EVENT immediately and then every hour -- 24 runs in
--   all (max_runs), i.e. for the next 24 hours -- and drops itself afterwards
--   (auto_drop). end_date at +24h is a backstop in case a run overruns.
--
-- ONE JOB PER SHIPMENT: calling again while a job is active does not start a
--   second one or restart the 24 hours; it answers with the running job's
--   schedule and "already_running": true -- UNLESS the carrier differs. A
--   different carrier means the user corrected a wrong one on the live screen,
--   so the job is dropped and recreated with it (a fresh 24 hours) and the
--   answer says "carrier_changed": true. A job left behind DISABLED or BROKEN is
--   dropped and replaced.
--
-- TRUST: the container number is taken from XXOTM_SHIPMENTS_T, not from the
--   request; the request's container_nbr is only checked against it. The
--   shipment must exist as DOOR_TO_DOOR. That bounds what any caller can start
--   (and spend JSONCargo quota on) to real door-to-door shipments, one job each.
--   shipping_line is validated against JSONCargo's fixed carrier list.
--
-- RESPONSE (HTTP 200; response_code carries the outcome):
--   200 { "response_code": 200, "response_message": "...",
--         "data": { "job_name", "shipment_nbr", "container_nbr",
--                   "shipping_line", "already_running", "carrier_changed",
--                   "runs_total", "runs_done", "next_run", "ends_at" } }
--   400 bad or missing input   404 not a door-to-door shipment   500 error
--
-- PRIVILEGE: the owning schema needs CREATE JOB.
--
-- INSPECT: select job_name, state, run_count, next_run_date, end_date
--            from user_scheduler_jobs where job_name like 'XXOTM_D2D_TRK_%';
--          select job_name, status, actual_start_date, additional_info
--            from user_scheduler_job_run_details
--           where job_name like 'XXOTM_D2D_TRK_%' order by log_date desc;
-- STOP ONE: exec dbms_scheduler.drop_job('XXOTM_D2D_TRK_<SHIPMENT>', force => true);
-- ============================================================================
CREATE OR REPLACE EDITIONABLE PROCEDURE XX_OTM_START_D2D_TRACKING (
   p_body in blob
) as
   -- Created Date : 30-Sep-2026
   -- Description  : Starts the 24-hour, hourly door-to-door tracking job.
   c_runs          constant pls_integer  := 24;
   c_worker        constant varchar2(60) := 'XX_OTM_POST_D2D_TRACKING_EVENT';

   l_json          json_object_t;
   l_input_nbr     varchar2(200);
   l_input_cont    varchar2(200);
   l_line          varchar2(100);
   l_shipment_nbr  varchar2(200);
   l_cont_no       varchar2(200);
   l_job           varchar2(128);
   l_state         varchar2(30);
   l_already       boolean := false;
   l_job_line      varchar2(100);
   l_carrier_changed boolean := false;
   l_next_run      timestamp with time zone;
   l_end           timestamp with time zone;
   l_run_count     number;

   l_lines         constant apex_t_varchar2 := apex_t_varchar2(
      'MAERSK', 'HAPAG_LLOYD', 'HMM', 'ONE', 'EVERGREEN',
      'MSC', 'CMA_CGM', 'COSCO', 'ZIM', 'YANG_MING', 'PIL'
   );

   -- Every early exit goes through here, so each one is a well-formed envelope.
   procedure respond(p_code in pls_integer, p_message in varchar2) is
   begin
      apex_json.free_output;
      apex_json.initialize_clob_output;
      apex_json.open_object;
      apex_json.write('response_code', p_code);
      apex_json.write('response_message', p_message);
      apex_json.close_object;
      xxotm_print_clob(apex_json.get_clob_output);
      apex_json.free_output;
   end respond;

   function iso(p_ts in timestamp with time zone) return varchar2 is
   begin
      return to_char(sys_extract_utc(p_ts), 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
   end iso;
begin
   -- 1. Parse and validate the request.
   begin
      l_json := json_object_t.parse(p_body);
   exception
      when others then
         respond(400, 'The request body must be a JSON object.');
         return;
   end;
   l_input_nbr  := trim(regexp_replace(upper(l_json.get_string('shipment_nbr')), '^NAQLEEN\.'));
   l_input_cont := upper(regexp_replace(l_json.get_string('container_nbr'), '[[:space:]-]'));
   l_line       := upper(trim(l_json.get_string('shipping_line')));

   if l_input_nbr is null then
      respond(400, 'shipment_nbr is required.');
      return;
   end if;
   if l_line is null or l_line not member of l_lines then
      respond(400, 'shipping_line must be one of: ' || apex_string.join(l_lines, ', ') || '.');
      return;
   end if;

   begin
      select replace(s.shipment_xid, 'NAQLEEN.', ''),
             upper(regexp_replace(s.cont_no, '[[:space:]-]'))
        into l_shipment_nbr, l_cont_no
        from xxotm_shipments_t s
       where s.shipment_xid in ( l_input_nbr, 'NAQLEEN.' || l_input_nbr )
         and s.shipment_name = 'DOOR_TO_DOOR'
       fetch first 1 row only;
   exception
      when no_data_found then
         respond(404, l_input_nbr || ' is not a door-to-door shipment.');
         return;
   end;

   if l_cont_no is null then
      respond(400, l_shipment_nbr || ' has no container number yet, so there is nothing to track.');
      return;
   end if;
   if not regexp_like(l_cont_no, '^[A-Z]{4}[0-9]{7}$') then
      respond(400, l_cont_no || ' is not a valid container number.');
      return;
   end if;
   if l_input_cont is not null and l_input_cont <> l_cont_no then
      respond(400, 'Container ' || l_input_cont || ' does not match ' || l_shipment_nbr
                   || ' (OTM has ' || l_cont_no || '). Refresh the shipments list and try again.');
      return;
   end if;

   -- 2. One job per shipment. Scheduler names allow [A-Z0-9_]; OTM ids use '-'.
   l_job := 'XXOTM_D2D_TRK_' || substr(regexp_replace(l_shipment_nbr, '[^A-Z0-9]', '_'), 1, 110);

   begin
      select state
        into l_state
        from user_scheduler_jobs
       where job_name = l_job;
   exception
      when no_data_found then
         l_state := null;
   end;

   if l_state in ('SCHEDULED', 'RUNNING', 'RETRY SCHEDULED') then
      -- The running job's carrier is its 3rd argument. A different (verified)
      -- carrier means the job's one was wrong: restart with the right one.
      begin
         select value
           into l_job_line
           from user_scheduler_job_args
          where job_name = l_job
            and argument_position = 3;
      exception
         when no_data_found then
            l_job_line := null;
      end;
      if l_job_line is null or l_job_line = l_line then
         l_already := true;
      else
         l_carrier_changed := true;
      end if;
   end if;

   if not l_already then
      if l_state is not null then
         -- DISABLED / BROKEN / COMPLETED-but-not-dropped, or a carrier change:
         -- replace it. force => true also stops a run that is mid-flight.
         dbms_scheduler.drop_job(l_job, force => true);
      end if;
      begin
         dbms_scheduler.create_job(
            job_name            => l_job,
            job_type            => 'STORED_PROCEDURE',
            job_action          => c_worker,
            number_of_arguments => 3,
            start_date          => systimestamp,
            repeat_interval     => 'FREQ=HOURLY;INTERVAL=1',
            end_date            => systimestamp + interval '1' day,
            enabled             => false,
            auto_drop           => true,
            comments            => 'Hourly OTM LIVE_TRACKING events for door-to-door shipment '
                                   || l_shipment_nbr || ' (' || l_cont_no || ', ' || l_line || ')'
         );
         dbms_scheduler.set_job_argument_value(l_job, 1, l_shipment_nbr);
         dbms_scheduler.set_job_argument_value(l_job, 2, l_cont_no);
         dbms_scheduler.set_job_argument_value(l_job, 3, l_line);
         dbms_scheduler.set_attribute(l_job, 'max_runs', c_runs);
         -- start_date is already past by now, so enabling runs it straight away.
         dbms_scheduler.enable(l_job);
      exception
         when others then
            -- ORA-27477: a simultaneous click created it first. Same outcome.
            if sqlcode = -27477 then
               l_already := true;
            else
               raise;
            end if;
      end;
   end if;

   begin
      select next_run_date, end_date, run_count
        into l_next_run, l_end, l_run_count
        from user_scheduler_jobs
       where job_name = l_job;
   exception
      when no_data_found then
         null;   -- an existing job just finished its last run and dropped itself
   end;

   -- 3. Respond.
   apex_json.initialize_clob_output;
   apex_json.open_object;
   apex_json.write('response_code', 200);
   apex_json.write('response_message',
      case when l_already
           then 'Already sending hourly tracking updates for ' || l_shipment_nbr
           when l_carrier_changed
           then 'Hourly tracking restarted for ' || l_shipment_nbr || ' with ' || l_line || ': '
                || c_runs || ' updates over the next 24 hours'
           else 'Hourly tracking started for ' || l_shipment_nbr || ': ' || c_runs || ' updates over the next 24 hours'
      end);
   apex_json.open_object('data');
   apex_json.write('job_name',        l_job);
   apex_json.write('shipment_nbr',    l_shipment_nbr);
   apex_json.write('container_nbr',   l_cont_no);
   apex_json.write('shipping_line',   l_line);
   apex_json.write('already_running', l_already);
   apex_json.write('carrier_changed', l_carrier_changed);
   apex_json.write('runs_total',      c_runs);
   apex_json.write('runs_done',       nvl(l_run_count, 0));
   apex_json.write('next_run',        iso(l_next_run));
   apex_json.write('ends_at',         iso(l_end));
   apex_json.close_object;
   apex_json.close_object;
   xxotm_print_clob(apex_json.get_clob_output);
   apex_json.free_output;
exception
   when others then
      dbms_output.put_line('[ERROR] XX_OTM_START_D2D_TRACKING: ' || sqlerrm);
      respond(500, 'Error: ' || sqlerrm);
end xx_otm_start_d2d_tracking;
/
