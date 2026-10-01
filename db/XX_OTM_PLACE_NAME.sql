-- ============================================================================
-- OBJECT   : XX_OTM_PLACE_NAME
-- PURPOSE  : A human name for a point at sea, for a tracking event's "last
--            location" (attribute16) -- used by the voyage mock
--            (XX_OTM_MOCK_VOYAGE_EVENTS) for every in-transit event.
-- ----------------------------------------------------------------------------
-- RULES, in order:
--   1. Inside a narrow strait          -> its name ("Bab-el-Mandeb Strait")
--   2. Within 40 nm of a known port or headland -> "Off <place>"
--                                         ("Off Mundra, IN", "Off Socotra, YE")
--   3. Inside a named sea area         -> its name ("Arabian Sea", "Red Sea")
--   4. Otherwise                       -> NULL (the caller says "At sea")
--   Sea areas are lat/lon boxes, most specific first, so "Gulf of Aden" wins
--   over the "Arabian Sea" box it overlaps. Coverage is the India <-> Gulf /
--   Red Sea trade; add places or areas below for other lanes.
-- No API calls -- pure lookup, so it costs nothing per event.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE FUNCTION XX_OTM_PLACE_NAME (
   p_lat in number,
   p_lon in number
) return varchar2 as
   -- Created Date : 01-Oct-2026
   c_near_nm  constant number := 40;
   c_earth_nm constant number := 3440.065;

   type t_place is record (name varchar2(60), lat number, lon number);
   type t_place_tab is table of t_place;
   type t_area is record (name varchar2(60), lat_min number, lat_max number, lon_min number, lon_max number);
   type t_area_tab is table of t_area;

   l_places  t_place_tab;
   l_areas   t_area_tab;
   l_best    varchar2(60);
   l_best_nm number := c_near_nm;
   l_nm      number;

   function place(p_name varchar2, p_lat number, p_lon number) return t_place is
      r t_place;
   begin
      r.name := p_name; r.lat := p_lat; r.lon := p_lon;
      return r;
   end place;

   function area(p_name varchar2, p_lat_min number, p_lat_max number, p_lon_min number, p_lon_max number) return t_area is
      r t_area;
   begin
      r.name := p_name; r.lat_min := p_lat_min; r.lat_max := p_lat_max; r.lon_min := p_lon_min; r.lon_max := p_lon_max;
      return r;
   end area;

   function nm_between(a_lat number, a_lon number, b_lat number, b_lon number) return number is
      c_rad constant number := acos(-1) / 180;
      h     number;
   begin
      h := power(sin((b_lat - a_lat) * c_rad / 2), 2)
           + cos(a_lat * c_rad) * cos(b_lat * c_rad) * power(sin((b_lon - a_lon) * c_rad / 2), 2);
      return 2 * c_earth_nm * asin(sqrt(h));
   end nm_between;
begin
   if p_lat is null or p_lon is null then
      return null;
   end if;

   -- 1. Straits
   if p_lat between 12.30 and 12.90 and p_lon between 43.10 and 43.70 then return 'Bab-el-Mandeb Strait'; end if;
   if p_lat between 25.80 and 27.00 and p_lon between 55.80 and 57.00 then return 'Strait of Hormuz'; end if;

   -- 2. Near a known port or headland
   l_places := t_place_tab(
      place('Mundra, IN', 22.74, 69.70),
      place('Kandla, IN', 23.03, 70.22),
      place('Okha, IN', 22.47, 69.07),
      place('Porbandar, IN', 21.64, 69.60),
      place('Veraval, IN', 20.90, 70.37),
      place('Mumbai, IN', 18.95, 72.90),
      place('Mormugao, IN', 15.41, 73.80),
      place('Mangaluru, IN', 12.92, 74.80),
      place('Kochi, IN', 9.97, 76.24),
      place('Kanyakumari, IN', 8.08, 77.55),
      place('Tuticorin, IN', 8.76, 78.18),
      place('Chennai, IN', 13.09, 80.29),
      place('Krishnapatnam, IN', 14.25, 80.13),
      place('Kakinada, IN', 16.94, 82.25),
      place('Visakhapatnam, IN', 17.69, 83.30),
      place('Paradip, IN', 20.26, 86.67),
      place('Haldia, IN', 22.03, 88.06),
      place('Karachi, PK', 24.80, 66.97),
      place('Colombo, LK', 6.95, 79.85),
      place('Galle, LK', 6.03, 80.22),
      place('Hambantota, LK', 6.12, 81.11),
      place('Trincomalee, LK', 8.57, 81.23),
      place('Male, MV', 4.18, 73.51),
      place('Jebel Ali, AE', 25.01, 55.06),
      place('Fujairah, AE', 25.12, 56.36),
      place('Muscat, OM', 23.62, 58.59),
      place('Ras al Hadd, OM', 22.53, 59.80),
      place('Masirah, OM', 20.40, 58.80),
      place('Duqm, OM', 19.67, 57.70),
      place('Salalah, OM', 16.94, 54.00),
      place('Socotra, YE', 12.50, 53.90),
      place('Mukalla, YE', 14.53, 49.13),
      place('Aden, YE', 12.79, 44.98),
      place('Mocha, YE', 13.32, 43.25),
      place('Hodeidah, YE', 14.80, 42.95),
      place('Djibouti, DJ', 11.60, 43.15),
      place('Berbera, SO', 10.44, 45.01),
      place('Bosaso, SO', 11.28, 49.18),
      place('Cape Guardafui, SO', 11.83, 51.28),
      place('Assab, ER', 13.00, 42.74),
      place('Massawa, ER', 15.61, 39.48),
      place('Jizan, SA', 16.89, 42.55),
      place('Port Sudan, SD', 19.60, 37.22),
      place('Jeddah, SA', 21.48, 39.17),
      place('Yanbu, SA', 24.09, 38.06)
   );
   for i in 1..l_places.count loop
      l_nm := nm_between(p_lat, p_lon, l_places(i).lat, l_places(i).lon);
      if l_nm < l_best_nm then
         l_best    := l_places(i).name;
         l_best_nm := l_nm;
      end if;
   end loop;
   if l_best is not null then
      return 'Off ' || l_best;
   end if;

   -- 3. Sea areas, most specific first
   l_areas := t_area_tab(
      area('Gulf of Kutch', 22.30, 23.20, 68.90, 70.60),
      area('Gulf of Khambhat', 20.50, 22.50, 71.50, 73.00),
      area('Persian Gulf', 23.50, 30.50, 47.50, 56.40),
      area('Gulf of Oman', 22.40, 26.00, 56.40, 60.50),
      area('Red Sea', 12.90, 30.00, 32.00, 43.50),
      area('Gulf of Aden', 10.50, 15.20, 43.50, 51.50),
      area('Gulf of Mannar', 8.00, 9.30, 78.00, 79.90),
      area('Palk Strait', 9.30, 10.40, 79.00, 80.40),
      area('Laccadive Sea', 5.50, 14.00, 72.50, 78.50),
      area('Andaman Sea', 5.00, 17.00, 92.50, 99.00),
      area('Bay of Bengal', 5.00, 23.00, 80.00, 92.50),
      area('Arabian Sea', 0.00, 25.50, 51.00, 74.50),
      area('Indian Ocean', -40.00, 30.00, 20.00, 120.00)
   );
   for i in 1..l_areas.count loop
      if p_lat between l_areas(i).lat_min and l_areas(i).lat_max
         and p_lon between l_areas(i).lon_min and l_areas(i).lon_max then
         return l_areas(i).name;
      end if;
   end loop;

   return null;
end xx_otm_place_name;
/
