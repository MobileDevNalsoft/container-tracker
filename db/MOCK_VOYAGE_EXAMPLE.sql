-- ============================================================================
-- MOCK_VOYAGE_EXAMPLE.sql -- backfill mock hourly LIVE_TRACKING events for one
-- delivered container, using XX_OTM_MOCK_VOYAGE_EVENTS.
-- ----------------------------------------------------------------------------
-- Example: SH20261001-0002 / TCLU2763756 (MSC), Gangavaram -> Jeddah DIRECT --
--   no transshipment port -- as JSONCargo reports it: ATD origin 2026-07-04
--   00:00, ETA final destination 2026-09-24 00:00, last vessel MSC VIRGINIA.
-- Route: 26 waypoints marked on the map (south of Sri Lanka, across the
--   Arabian Sea, Gulf of Aden, Bab-el-Mandeb, up the Red Sea), 4,356 nm.
-- Times are taken as Saudi time (+03:00).
--
-- p_speed_kn => NULL spreads the voyage over the whole ATD -> ETA (2.2 kn):
--   the position moves every hour and the vessel arrives exactly at ETA.
--   1,969 hourly events: #1 Departed, #2-#1968 In transit, #1969 Arrived.
-- p_speed_kn => 14 instead sails it at a realistic 14 kn (13 days, arriving
--   16 Jul) and then waits at the Jeddah anchorage until ETA: 312 moving +
--   1,657 waiting events (add p_dwell_interval_hours => 24 for ~383 in all).
--
-- Steps: 1 dry run -> 2 post the first 3 and check them in OTM -> 3 full run.
--   The full run makes ~1,969 OTM calls (roughly 30-60 minutes), so it runs
--   as a one-off background job instead of holding a session open.
--   Step 2 posts events #1-3; step 3 posts ALL events again, so #1-3 are
--   posted twice -- harmless for a mock, or delete them in OTM first.
-- ============================================================================

-- ---------------------------------------------------------------- 1. dry run
set serveroutput on size unlimited
begin
   xx_otm_mock_voyage_events(
      p_shipment_nbr => 'SH20261001-0002',
      p_origin_name  => 'Gangavaram, IN',
      p_start_time   => timestamp '2026-07-04 00:00:00 +03:00',
      p_end_time     => timestamp '2026-09-24 00:00:00 +03:00',
      p_legs         => q'~[
         { "to": "Jeddah, SA", "vessel": "MSC VIRGINIA",
           "path": [[17.639557677288842,83.67784224494899],[14.193094477615109,85.63637540265327],
                    [11.45665636096878,86.31584577267355],[7.436519307858466,86.31584577267355],
                    [4.109314338256859,86.31584577267355],[3.900784642961706,86.52488608618168],
                    [1.708625008981432,83.59832169706777],[1.290688518807748,75.02766884323412],
                    [4.005056132889755,69.90618116228478],[8.057912998355576,64.47113301107319],
                    [10.121946616632155,62.27620971923775],[10.430476918831472,62.589770189499966],
                    [12.785094712679072,56.21404062750177],[12.887002869669274,51.82419404383088],
                    [12.070602732695033,46.59818625959823],[12.205705826418349,43.82735397094457],
                    [12.494077666209622,43.45446562872517],[12.873023751064727,43.174799372060605],
                    [13.478141414074358,42.7708370013229],[13.97621608331049,42.22704150225292],
                    [15.284076408351938,41.41911676077753],[17.886167636897785,40.00510907922321],
                    [18.91898142604598,39.02921744905086],[20.016003501846022,38.503737340496514],
                    [21.105427222972754,38.72894310130552],[21.594843264157046,39.066751742519024]] }
      ]~',
      p_speed_kn     => null,
      p_post         => 'N'
   );
end;
/

-- ------------------------------------------------- 2. post the first 3 only
-- begin
--    xx_otm_mock_voyage_events(
--       p_shipment_nbr => 'SH20261001-0002',
--       p_origin_name  => 'Gangavaram, IN',
--       p_start_time   => timestamp '2026-07-04 00:00:00 +03:00',
--       p_end_time     => timestamp '2026-09-24 00:00:00 +03:00',
--       p_legs         => q'~[ ...same legs as above... ]~',
--       p_speed_kn     => null,
--       p_post         => 'Y',
--       p_max_events   => 3
--    );
-- end;
-- /

-- -------------------------------------- 3. full run, as a one-off background job
-- begin
--    dbms_scheduler.create_job(
--       job_name   => 'XXOTM_MOCK_VOYAGE_JOB',
--       job_type   => 'PLSQL_BLOCK',
--       job_action => q'#begin
--          xx_otm_mock_voyage_events(
--             p_shipment_nbr => 'SH20261001-0002',
--             p_origin_name  => 'Gangavaram, IN',
--             p_start_time   => timestamp '2026-07-04 00:00:00 +03:00',
--             p_end_time     => timestamp '2026-09-24 00:00:00 +03:00',
--             p_legs         => q'~[ ...same legs as above... ]~',
--             p_speed_kn     => null,
--             p_post         => 'Y');
--       end;#',
--       enabled    => true,
--       auto_drop  => true,
--       comments   => 'One-off mock voyage backfill for SH20261001-0002');
-- end;
-- /
-- Progress: select count(*) from xx_ws_payloads_t
--            where interface_doc_type = 'LIVE_TRACKING' and interface_doc_number = 'SH20261001-0002';
-- Outcome:  select status, additional_info from user_scheduler_job_run_details
--            where job_name = 'XXOTM_MOCK_VOYAGE_JOB' order by log_date desc;
