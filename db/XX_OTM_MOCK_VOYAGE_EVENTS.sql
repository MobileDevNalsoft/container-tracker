-- ============================================================================
-- OBJECT   : XX_OTM_MOCK_VOYAGE_EVENTS
-- PURPOSE  : Backfills a shipment with MOCK hourly LIVE_TRACKING events, as
--            if it had been tracked live: the vessel moves along a real sea lane
--            from ATD to ETA, so the shipment's journey can be seen in OTM.
--            Works for a completed voyage and for one still in progress (see
--            IN-PROGRESS SHIPMENTS). Never posts an event in the future.
--            Manual tool -- never scheduled.
-- RUN IT   : see MOCK_VOYAGE_EXAMPLE.sql (dry run -> post a few -> full run).
-- ----------------------------------------------------------------------------
-- HOW THE TIMELINE IS MODELLED (to look like a real voyage, not a crawl)
--   * The route is given as legs: each leg is a list of [lat, lon] waypoints
--     along the shipping lane (a straight line would cut across land), ending
--     at a port. Several legs = transshipment ports in between.
--   * Each leg is sailed at p_speed_kn (default 14 kn, a typical container
--     service speed) -- leg time = leg length / speed.
--   * Whatever ATD->ETA time is left over is spent IN PORT, split evenly over
--     the transshipment ports, so the vessel arrives at the destination exactly
--     at ETA. With a single leg there is no hub, so the vessel arrives early and
--     waits at the destination ("Waiting at anchorage") until ETA.
--   * If even sailing flat out at p_speed_kn cannot cover the route by ETA, the
--     speed is raised just enough, with no time in port.
--   * p_speed_kn => NULL spreads the voyage evenly over ATD -> ETA instead: the
--     vessel moves every hour and arrives exactly at ETA, with no waiting.
--
-- HOW EACH POSITION IS CALCULATED
--   Leg length = sum of great-circle (haversine) distances between consecutive
--   waypoints. For an event h hours after the leg's departure, the distance
--   covered is (h / leg hours) * leg length; the position is interpolated
--   linearly between the two waypoints that bracket that distance. In port, the
--   position is the port's own coordinates. (Routes crossing the 180th
--   meridian are not supported.)
--
-- EVENTS: one per p_interval_hours while sailing and one per
--   p_dwell_interval_hours in port (both default 1 = hourly), always including
--   the departure, every arrival/departure at a port, and the final arrival.
--   Each event is the standard LIVE_TRACKING payload (XX_OTM_LIVE_TRACKING_PAYLOAD)
--   with its own historical event time; the position goes in "stops".
--     attribute13 = ETA (p_end_time)      attribute14 = ATD (p_start_time)
--     attribute15 = the event's time
--     attribute16 = where the vessel is: the port when departing, in port or
--                   arrived; otherwise the nearest named place or sea area
--                   (XX_OTM_PLACE_NAME) -- "Off Okha, IN", "Arabian Sea",
--                   "Bab-el-Mandeb Strait", "Red Sea" -- else "At sea"
--     attribute17 = Departed / In transit / Arrived at transshipment port /
--                   At transshipment port / Waiting at anchorage /
--                   p_arrival_status (default "Arrived")
--     attribute18 = the vessel of the current (or last) leg
--
-- IN-PROGRESS SHIPMENTS
--   p_until    the last moment to post events for (default: ETA). It is never
--              later than now, so an in-progress shipment is only backfilled
--              up to the present:
--                * still at sea  -> the events stop at the vessel's position
--                                   now; no arrival event
--                * already past ETA but not completed -> the arrival event,
--                  then one event per p_dwell_interval_hours at the
--                  destination, all with p_arrival_status, up to p_until
--   p_arrival_status  status of the arrival and every event after it, e.g.
--              'Discharged from Vessel' (default 'Arrived')
--   p_from     skip events at or before this time -- for topping up later
--              without re-posting what an earlier run already sent
--
-- p_post: 'N' (default) is a dry run -- prints the plan and every event, posts
--   nothing. 'Y' posts each event through XX_OTM_SEND_TRACKING_EVENT (logged to
--   XX_WS_PAYLOADS_T). p_max_events stops after that many events -- use it to
--   post the first two or three and check them in OTM before a full run.
--
-- NOT IDEMPOTENT: running it twice with p_post => 'Y' posts every event twice.
-- No JSONCargo calls -- costs no JSONCargo quota.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE PROCEDURE XX_OTM_MOCK_VOYAGE_EVENTS (
   p_shipment_nbr         in varchar2,
   p_origin_name          in varchar2,
   p_legs                 in clob,
   p_start_time           in timestamp with time zone,
   p_end_time             in timestamp with time zone,
   p_speed_kn             in number   default 14,
   p_interval_hours       in number   default 1,
   p_dwell_interval_hours in number   default 1,
   p_post                 in varchar2 default 'N',
   p_max_events           in number   default null,
   p_until                in timestamp with time zone default null,
   p_arrival_status       in varchar2 default 'Arrived',
   p_from                 in timestamp with time zone default null
) as
   -- Created Date : 01-Oct-2026
   c_earth_nm  constant number := 3440.065;          -- mean Earth radius, nautical miles

   type t_num_tab is table of number index by pls_integer;
   type t_leg is record (
      to_name  varchar2(200),
      vessel   varchar2(200),
      n        pls_integer,
      lats     t_num_tab,
      lons     t_num_tab,
      cum_nm   t_num_tab,       -- distance along the leg at each waypoint; cum_nm(1) = 0
      dist_nm  number,
      sail_h   number,
      dep_h    number,          -- hours after p_start_time the leg departs
      arr_h    number           -- hours after p_start_time it arrives
   );
   type t_leg_tab is table of t_leg index by pls_integer;

   l_legs        t_leg_tab;
   l_leg         t_leg;
   l_empty_leg   t_leg;
   l_n           pls_integer;
   l_arr         json_array_t;
   l_obj         json_object_t;
   l_path        json_array_t;
   l_pt          json_array_t;

   l_total_h     number;
   l_until_h     number;          -- last event hour (<= now)
   l_from_h      number;          -- events at or before this hour are skipped
   l_total_nm    number := 0;
   l_speed       number;
   l_dwell_each  number := 0;
   l_t           number;

   l_eta_text    varchar2(40);
   l_atd_text    varchar2(40);

   -- position / phase of the current hour
   l_leg_no      pls_integer;
   l_sailing     boolean;
   l_lat         number;
   l_lon         number;
   l_phase       pls_integer;
   l_prev_phase  pls_integer := -1;
   l_first       boolean;

   l_count       pls_integer := 0;
   l_moving      pls_integer := 0;
   l_in_port     pls_integer := 0;
   l_posted      pls_integer := 0;
   l_ok          pls_integer := 0;
   l_failed      pls_integer := 0;
   l_done        boolean := false;
   l_arrival_done boolean := false;

   function nm_between(a_lat number, a_lon number, b_lat number, b_lon number) return number is
      c_rad constant number := acos(-1) / 180;
      h     number;
   begin
      h := power(sin((b_lat - a_lat) * c_rad / 2), 2)
           + cos(a_lat * c_rad) * cos(b_lat * c_rad) * power(sin((b_lon - a_lon) * c_rad / 2), 2);
      return 2 * c_earth_nm * asin(sqrt(h));
   end nm_between;

   function hours_between(a timestamp with time zone, b timestamp with time zone) return number is
   begin
      return (cast(sys_extract_utc(b) as date) - cast(sys_extract_utc(a) as date)) * 24;
   end hours_between;

   function fmt_coord(p_value number) return varchar2 is
   begin
      return to_char(round(p_value, 6), 'FM990.000000', 'NLS_NUMERIC_CHARACTERS=''.,''');
   end fmt_coord;

   function fmt_time(p_h number) return varchar2 is
   begin
      return to_char((p_start_time + numtodsinterval(p_h, 'HOUR')) at time zone 'Asia/Riyadh',
                     'YYYY-MM-DD HH24:MI TZH:TZM');
   end fmt_time;

   -- Where the vessel is p_h hours after departure, and in which phase.
   procedure locate(p_h in number) is
      d   number;
      seg number;
      f   number;
   begin
      for i in 1..l_n loop
         if p_h < l_legs(i).dep_h then
            -- in port, waiting to depart on leg i: the end of leg i-1
            l_leg_no  := i - 1;
            l_sailing := false;
            l_lat     := l_legs(i - 1).lats(l_legs(i - 1).n);
            l_lon     := l_legs(i - 1).lons(l_legs(i - 1).n);
            return;
         elsif p_h < l_legs(i).arr_h then
            l_leg_no  := i;
            l_sailing := true;
            d := (p_h - l_legs(i).dep_h) / l_legs(i).sail_h * l_legs(i).dist_nm;
            for j in 1..l_legs(i).n - 1 loop
               if d <= l_legs(i).cum_nm(j + 1) or j = l_legs(i).n - 1 then
                  seg := l_legs(i).cum_nm(j + 1) - l_legs(i).cum_nm(j);
                  f   := case when seg > 0 then least(greatest((d - l_legs(i).cum_nm(j)) / seg, 0), 1) else 0 end;
                  l_lat := l_legs(i).lats(j) + (l_legs(i).lats(j + 1) - l_legs(i).lats(j)) * f;
                  l_lon := l_legs(i).lons(j) + (l_legs(i).lons(j + 1) - l_legs(i).lons(j)) * f;
                  return;
               end if;
            end loop;
         end if;
      end loop;
      -- past the last arrival: at the destination
      l_leg_no  := l_n;
      l_sailing := false;
      l_lat     := l_legs(l_n).lats(l_legs(l_n).n);
      l_lon     := l_legs(l_n).lons(l_legs(l_n).n);
   end locate;

   procedure emit(p_h in number, p_status in varchar2, p_location in varchar2, p_vessel in varchar2) is
      l_request clob;
      l_http    number;
      l_resp    clob;
   begin
      -- Already posted by an earlier run (p_from).
      if l_from_h is not null and p_h <= l_from_h then
         return;
      end if;
      if p_max_events is not null and l_count >= p_max_events then
         l_done := true;
         return;
      end if;
      l_count := l_count + 1;
      if l_sailing then l_moving := l_moving + 1; else l_in_port := l_in_port + 1; end if;

      if p_post = 'Y' then
         l_request := xx_otm_live_tracking_payload(
            p_shipment_nbr  => p_shipment_nbr,
            p_event_time    => p_start_time + numtodsinterval(p_h, 'HOUR'),
            p_lat           => fmt_coord(l_lat),
            p_lon           => fmt_coord(l_lon),
            p_eta           => l_eta_text,
            p_atd           => l_atd_text,
            p_last_location => p_location,
            p_status        => p_status,
            p_vessel        => p_vessel
         );
         xx_otm_send_tracking_event(l_request, p_shipment_nbr, l_http, l_resp);
         l_posted := l_posted + 1;
         if l_http between 200 and 299 then
            l_ok := l_ok + 1;
         else
            l_failed := l_failed + 1;
            if l_failed <= 5 then
               dbms_output.put_line('  FAILED #' || l_count || ' (HTTP ' || nvl(to_char(l_http), 'none') || '): '
                                    || dbms_lob.substr(l_resp, 300, 1));
            end if;
         end if;
         if mod(l_count, 100) = 0 then
            dbms_output.put_line('  ... ' || l_count || ' events posted');
         end if;
      else
         dbms_output.put_line(rpad('#' || l_count, 7) || rpad(fmt_time(p_h), 25)
                              || rpad(fmt_coord(l_lat) || ', ' || fmt_coord(l_lon), 24)
                              || rpad(p_status, 31) || p_location
                              || case when p_vessel is not null then '  [' || p_vessel || ']' end);
      end if;
   end emit;

   -- Status, last location and vessel for the hour just located.
   procedure emit_current(p_h in number) is
      l_status   varchar2(100);
      l_location varchar2(200);
      l_vessel   varchar2(200);
   begin
      l_vessel := l_legs(greatest(l_leg_no, 1)).vessel;
      if p_h = 0 then
         l_status   := 'Departed';
         l_location := p_origin_name;
         l_vessel   := l_legs(1).vessel;
      elsif p_h >= l_total_h then
         -- the arrival itself and, for a shipment not yet completed, every
         -- event after it at the destination
         l_status   := p_arrival_status;
         l_location := l_legs(l_n).to_name;
         l_vessel   := l_legs(l_n).vessel;
      elsif l_sailing and l_first then
         l_status   := 'Departed';
         l_location := case when l_leg_no = 1 then p_origin_name else l_legs(l_leg_no - 1).to_name end;
      elsif l_sailing then
         l_status   := 'In transit';
         l_location := nvl(xx_otm_place_name(l_lat, l_lon), 'At sea');
      elsif l_leg_no < l_n then
         l_status   := case when l_first then 'Arrived at transshipment port' else 'At transshipment port' end;
         l_location := l_legs(l_leg_no).to_name;
      else
         l_status   := 'Waiting at anchorage';
         l_location := l_legs(l_n).to_name;
      end if;
      emit(p_h, l_status, l_location, l_vessel);
   end emit_current;

   -- Locates an hour and works out whether it starts a new phase.
   procedure step(p_h in number) is
   begin
      locate(p_h);
      l_phase := l_leg_no * 2 + case when l_sailing then 1 else 0 end;
      l_first := l_phase <> l_prev_phase;
      l_prev_phase := l_phase;
   end step;

   -- The arrival at ETA, when it falls between two whole hours after ATD.
   procedure emit_arrival is
   begin
      step(l_total_h);
      emit_current(l_total_h);
      l_arrival_done := true;
   end emit_arrival;
begin
   -- 1. Validate and parse the route.
   if p_post not in ('Y', 'N') then
      raise_application_error(-20201, 'p_post must be Y (post to OTM) or N (dry run).');
   end if;
   if p_start_time is null or p_end_time is null or p_end_time <= p_start_time then
      raise_application_error(-20202, 'p_end_time (ETA) must be after p_start_time (ATD).');
   end if;
   if nvl(p_speed_kn, 1) <= 0 or nvl(p_interval_hours, 0) < 1 or nvl(p_dwell_interval_hours, 0) < 1 then
      raise_application_error(-20203, 'p_speed_kn must be > 0 (or NULL to fit ATD -> ETA) and both intervals at least 1 hour.');
   end if;
   if p_start_time > systimestamp then
      raise_application_error(-20207, 'p_start_time (ATD) is in the future -- there is nothing to backfill yet.');
   end if;
   if p_arrival_status is null then
      raise_application_error(-20208, 'p_arrival_status cannot be empty.');
   end if;

   l_arr := json_array_t.parse(p_legs);
   l_n   := l_arr.get_size;
   if l_n < 1 then
      raise_application_error(-20204, 'p_legs must contain at least one leg.');
   end if;
   for i in 1..l_n loop
      l_leg := l_empty_leg;
      l_obj := treat(l_arr.get(i - 1) as json_object_t);
      l_leg.to_name := l_obj.get_string('to');
      l_leg.vessel  := l_obj.get_string('vessel');
      l_path := l_obj.get_array('path');
      l_leg.n := case when l_path is null then 0 else l_path.get_size end;
      if l_leg.to_name is null or l_leg.n < 2 then
         raise_application_error(-20205, 'Leg ' || i || ' needs a "to" name and a "path" of at least 2 [lat, lon] points.');
      end if;
      for j in 1..l_leg.n loop
         l_pt := treat(l_path.get(j - 1) as json_array_t);
         l_leg.lats(j) := l_pt.get_number(0);
         l_leg.lons(j) := l_pt.get_number(1);
         l_leg.cum_nm(j) := case when j = 1 then 0
                                 else l_leg.cum_nm(j - 1) + nm_between(l_leg.lats(j - 1), l_leg.lons(j - 1), l_leg.lats(j), l_leg.lons(j)) end;
      end loop;
      l_leg.dist_nm := l_leg.cum_nm(l_leg.n);
      l_total_nm    := l_total_nm + l_leg.dist_nm;
      l_legs(i)     := l_leg;
   end loop;

   -- 2. Plan the timeline: sail every leg at speed, spend the rest in port.
   l_total_h := hours_between(p_start_time, p_end_time);
   -- NULL = exactly the speed that covers the route in ATD -> ETA.
   l_speed   := greatest(nvl(p_speed_kn, 0), l_total_nm / l_total_h);
   if l_n > 1 then
      l_dwell_each := (l_total_h - l_total_nm / l_speed) / (l_n - 1);
   end if;
   l_t := 0;
   for i in 1..l_n loop
      l_legs(i).sail_h := l_legs(i).dist_nm / l_speed;
      l_legs(i).dep_h  := l_t;
      l_legs(i).arr_h  := l_t + l_legs(i).sail_h;
      l_t := l_legs(i).arr_h + case when i < l_n then l_dwell_each else 0 end;
   end loop;
   l_eta_text := to_char(p_end_time, 'YYYY-MM-DD HH24:MI');
   l_atd_text := to_char(p_start_time, 'YYYY-MM-DD HH24:MI');

   -- Never past now: an event in the future would be a prediction, not tracking.
   l_until_h := least(case when p_until is null then l_total_h else hours_between(p_start_time, p_until) end,
                      hours_between(p_start_time, systimestamp));
   if l_until_h < 0 then
      raise_application_error(-20209, 'p_until is before p_start_time (ATD).');
   end if;
   l_from_h := case when p_from is null then null else hours_between(p_start_time, p_from) end;

   dbms_output.put_line('MOCK VOYAGE for ' || p_shipment_nbr || '  (' || case p_post when 'Y' then 'POSTING' else 'DRY RUN' end || ')');
   dbms_output.put_line('  ' || p_origin_name || ' -> ' || l_legs(l_n).to_name || ': '
                        || round(l_total_nm) || ' nm at ' || round(l_speed, 1) || ' kn, '
                        || round(l_total_h) || ' h ATD->ETA');
   for i in 1..l_n loop
      dbms_output.put_line('  Leg ' || i || ' to ' || rpad(l_legs(i).to_name, 18) || lpad(round(l_legs(i).dist_nm), 6) || ' nm'
                           || '  depart ' || fmt_time(l_legs(i).dep_h) || '  arrive ' || fmt_time(l_legs(i).arr_h)
                           || case when i < l_n then '  then ' || round(l_dwell_each) || ' h in port' end);
   end loop;
   if l_n = 1 and l_legs(1).arr_h < l_total_h then
      dbms_output.put_line('  Arrives ' || round(l_total_h - l_legs(1).arr_h) || ' h early and waits at anchorage until ETA');
   end if;
   if l_until_h < l_total_h then
      dbms_output.put_line('  In progress: events up to ' || fmt_time(l_until_h) || ' only -- still at sea, no arrival yet');
   elsif l_until_h > l_total_h then
      dbms_output.put_line('  Arrives ' || fmt_time(l_total_h) || ' (' || p_arrival_status || '), then at '
                           || l_legs(l_n).to_name || ' up to ' || fmt_time(l_until_h));
   end if;
   if l_from_h is not null then
      dbms_output.put_line('  Skipping events up to ' || fmt_time(l_from_h) || ' (already posted)');
   end if;

   -- 3. One event per hour (or interval), plus every phase boundary, up to
   --    l_until_h.
   for k in 0..floor(l_until_h) loop
      exit when l_done;
      -- An arrival between whole hours goes out before the hours after it.
      if not l_arrival_done and l_total_h < k then
         emit_arrival;
         exit when l_done;
      end if;
      step(k);
      if k = l_total_h then
         l_arrival_done := true;
      end if;
      if k = 0 or k = l_total_h or l_first
         or (l_sailing and mod(k, p_interval_hours) = 0)
         or (not l_sailing and mod(k, p_dwell_interval_hours) = 0) then
         emit_current(k);
      end if;
   end loop;
   if not l_done and not l_arrival_done and l_total_h <= l_until_h then
      emit_arrival;
   end if;

   dbms_output.put_line(l_count || ' events (' || l_moving || ' moving, ' || l_in_port || ' in port)'
                        || case when p_post = 'Y' then ': ' || l_ok || ' accepted by OTM, ' || l_failed || ' failed'
                                else ' -- dry run, nothing posted' end);
   if p_post = 'Y' and l_posted > 0 and l_ok = 0 then
      raise_application_error(-20206, 'OTM accepted none of the ' || l_posted || ' events -- see the FAILED lines and XX_WS_PAYLOADS_T.');
   end if;
end xx_otm_mock_voyage_events;
/
