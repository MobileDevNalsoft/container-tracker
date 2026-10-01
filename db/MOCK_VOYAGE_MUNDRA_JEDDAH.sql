-- ============================================================================
-- MOCK_VOYAGE_MUNDRA_JEDDAH.sql -- mock hourly LIVE_TRACKING events for a
-- shipment that is NOT completed yet, using XX_OTM_MOCK_VOYAGE_EVENTS.
-- ----------------------------------------------------------------------------
-- The shipment, as JSONCargo reports it (CMA CGM):
--   Loading port MUNDRA (IN) -> discharging port JEDDAH (SA)
--   ATD origin 2026-09-10 08:48, ETA final destination 2026-09-30 16:18
--   Status "Discharged from Vessel", last location JEDDAH, last updated
--   2026-10-01 04:45, last vessel CMA CGM CENDRILLON.
--   So the sea voyage is over -- the box is off the ship at Jeddah -- but the
--   shipment is still open (not delivered).
--   "Shipped from PALWAL, HR" is the inland depot; the mock starts at the
--   loading port, Mundra, at ATD. Times are taken as Saudi time (+03:00).
--   The live map's vessel position (19.71 N, 58.05 E, off Oman) is the LAST
--   vessel's, after it sailed on -- not where the container is.
--
-- What gets posted (p_until => systimestamp, so never anything in the future):
--   10 Sep 08:48         Departed               Mundra, IN
--   10 Sep 09:48 onward  In transit             Off Mundra, IN -> Off Okha, IN ->
--                                               Arabian Sea -> Off Socotra, YE ->
--                                               Gulf of Aden -> Off Aden, YE ->
--                                               Bab-el-Mandeb Strait -> Off Assab, ER ->
--                                               Red Sea -> Off Jeddah, SA
--   30 Sep 16:18         Discharged from Vessel Jeddah, SA (arrival, at ETA)
--   then hourly          Discharged from Vessel Jeddah, SA ... up to now
--   No "delivered" event. 2,335 nm over 487.5 h (4.8 kn, moving every hour).
--   About 507 events if run at 10:00 on 1 Oct, one more for each hour later.
--
-- Route: 20 waypoints -- out of the Gulf of Kutch, across the Arabian Sea,
--   north of Socotra, then the same Gulf of Aden / Bab-el-Mandeb / Red Sea
--   points as the Gangavaram route. Checked against a coastline: all at sea.
--
-- Steps: 1 dry run -> 2 post the first 3, check them in OTM -> 3 full run as a
--   background job -> 4 later top-ups while the shipment stays open.
-- Replace <SHIPMENT_NBR> with the OTM shipment number.
-- ============================================================================

-- ---------------------------------------------------------------- 1. dry run
set serveroutput on size unlimited
begin
   xx_otm_mock_voyage_events(
      p_shipment_nbr   => '<SHIPMENT_NBR>',
      p_origin_name    => 'Mundra, IN',
      p_start_time     => timestamp '2026-09-10 08:48:00 +03:00',
      p_end_time       => timestamp '2026-09-30 16:18:00 +03:00',
      p_legs           => q'~[
         { "to": "Jeddah, SA", "vessel": "CMA CGM CENDRILLON",
           "path": [[22.74,69.70],[22.62,69.25],[22.55,68.85],[22.0,67.8],[18.5,62.0],
                    [14.8,56.8],[13.15,53.9],
                    [12.887002869669274,51.82419404383088],[12.070602732695033,46.59818625959823],
                    [12.205705826418349,43.82735397094457],[12.494077666209622,43.45446562872517],
                    [12.873023751064727,43.174799372060605],[13.478141414074358,42.7708370013229],
                    [13.97621608331049,42.22704150225292],[15.284076408351938,41.41911676077753],
                    [17.886167636897785,40.00510907922321],[18.91898142604598,39.02921744905086],
                    [20.016003501846022,38.503737340496514],[21.105427222972754,38.72894310130552],
                    [21.594843264157046,39.066751742519024]] }
      ]~',
      p_speed_kn       => null,
      p_until          => systimestamp,
      p_arrival_status => 'Discharged from Vessel',
      p_post           => 'N'
   );
end;
/

-- ------------------------------------------------- 2. post the first 3 only
--   Same call with:   p_post => 'Y',  p_max_events => 3

-- -------------------------------------- 3. full run, as a one-off background job
--   ~507 OTM calls (roughly 10-20 minutes). Re-posts #1-3 from step 2 --
--   harmless for a mock, or delete them in OTM first.
-- begin
--    dbms_scheduler.create_job(
--       job_name   => 'XXOTM_MOCK_VOYAGE_JOB',
--       job_type   => 'PLSQL_BLOCK',
--       job_action => q'#begin
--          xx_otm_mock_voyage_events(
--             p_shipment_nbr   => '<SHIPMENT_NBR>',
--             p_origin_name    => 'Mundra, IN',
--             p_start_time     => timestamp '2026-09-10 08:48:00 +03:00',
--             p_end_time       => timestamp '2026-09-30 16:18:00 +03:00',
--             p_legs           => q'~[ ...same legs as above... ]~',
--             p_speed_kn       => null,
--             p_until          => systimestamp,
--             p_arrival_status => 'Discharged from Vessel',
--             p_post           => 'Y');
--       end;#',
--       enabled    => true,
--       auto_drop  => true,
--       comments   => 'One-off mock voyage backfill for <SHIPMENT_NBR>');
-- end;
-- /
-- The run's DBMS_OUTPUT is not shown for a job; its last event time is the
-- newest REQUEST_PAYLOAD's eventdate:
--   select max(creation_date), count(*) from xx_ws_payloads_t
--    where interface_doc_type = 'LIVE_TRACKING' and interface_doc_number = '<SHIPMENT_NBR>';

-- ------------------------------------------------ 4. later top-ups (optional)
--   While the shipment stays open, post the hours since the last run without
--   repeating any: same call with p_post => 'Y' and
--      p_from  => <the last event time already posted, e.g. timestamp '2026-10-01 09:48:00 +03:00'>,
--      p_until => systimestamp
