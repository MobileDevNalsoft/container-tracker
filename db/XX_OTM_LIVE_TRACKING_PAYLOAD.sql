-- ============================================================================
-- OBJECT   : XX_OTM_LIVE_TRACKING_PAYLOAD
-- PURPOSE  : Builds the JSON body of one OTM LIVE_TRACKING tracking event. The
--            ONE place that knows the payload's shape, shared by the hourly job
--            (XX_OTM_POST_D2D_TRACKING_EVENT) and the voyage mock
--            (XX_OTM_MOCK_VOYAGE_EVENTS), so the two can never drift apart.
-- ----------------------------------------------------------------------------
-- SHAPE
--   { "statusCodeGid": "LIVE_TRACKING",
--     "eventdate":         { "value": "2026-10-01T08:23:55+03:00" },
--     "eventReceivedDate": { "value": "2026-10-01T08:23:55+03:00" },
--     "responsiblePartyGid": "CARRIER",
--     "shipmentGid": "NAQLEEN.SH20260930-0005",
--     "attribute13": ETA final destination,
--     "attribute14": ATD origin,
--     "attribute15": event time in UTC (2026-10-01T05:23:55.000000Z),
--     "attribute16": last location,
--     "attribute17": status,
--     "attribute18": vessel,
--     "stops": { "items": [ { "domainName": "NAQLEEN",
--                             "latitude": "21.556601", "longitude": "38.726101",
--                             "eventdate": { "value": "2026-10-01T08:23:55+03:00" } } ] },
--     "domainName": "NAQLEEN" }
--   Event times are Saudi local time with their offset (Asia/Riyadh, +03:00),
--   whatever the database server's own time zone. Null attributes are left
--   out; "stops" is left out unless both latitude and longitude are given.
-- ============================================================================
CREATE OR REPLACE EDITIONABLE FUNCTION XX_OTM_LIVE_TRACKING_PAYLOAD (
   p_shipment_nbr  in varchar2,
   p_event_time    in timestamp with time zone,
   p_lat           in varchar2,
   p_lon           in varchar2,
   p_eta           in varchar2,
   p_atd           in varchar2,
   p_last_location in varchar2,
   p_status        in varchar2,
   p_vessel        in varchar2
) return clob as
   -- Created Date : 01-Oct-2026
   l_event_time    varchar2(40);
   l_payload       json_object_t;
   l_date          json_object_t;
   l_stop          json_object_t;
   l_items         json_array_t;
   l_stops         json_object_t;
begin
   l_event_time := to_char(p_event_time at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI:SSTZH:TZM');

   l_payload := json_object_t();
   l_payload.put('statusCodeGid', 'LIVE_TRACKING');
   l_date := json_object_t();
   l_date.put('value', l_event_time);
   l_payload.put('eventdate', l_date);
   l_date := json_object_t();
   l_date.put('value', l_event_time);
   l_payload.put('eventReceivedDate', l_date);
   l_payload.put('responsiblePartyGid', 'CARRIER');
   -- REGEXP_REPLACE, not LTRIM: LTRIM's second argument is a character SET, so
   -- ltrim(x, 'NAQLEEN.') would also eat a leading N/A/Q/L/E of the id itself.
   l_payload.put('shipmentGid', 'NAQLEEN.' || trim(regexp_replace(p_shipment_nbr, '^NAQLEEN\.')));
   if p_eta is not null then l_payload.put('attribute13', p_eta); end if;
   if p_atd is not null then l_payload.put('attribute14', p_atd); end if;
   l_payload.put('attribute15', to_char(sys_extract_utc(p_event_time), 'YYYY-MM-DD"T"HH24:MI:SS.FF6"Z"'));
   if p_last_location is not null then l_payload.put('attribute16', p_last_location); end if;
   if p_status is not null then l_payload.put('attribute17', p_status); end if;
   if p_vessel is not null then l_payload.put('attribute18', p_vessel); end if;

   -- The position travels as a stop, not as attributes.
   if p_lat is not null and p_lon is not null then
      l_stop := json_object_t();
      l_stop.put('domainName', 'NAQLEEN');
      l_stop.put('latitude', p_lat);
      l_stop.put('longitude', p_lon);
      l_date := json_object_t();
      l_date.put('value', l_event_time);
      l_stop.put('eventdate', l_date);
      l_items := json_array_t();
      l_items.append(l_stop);
      l_stops := json_object_t();
      l_stops.put('items', l_items);
      l_payload.put('stops', l_stops);
   end if;

   l_payload.put('domainName', 'NAQLEEN');
   return l_payload.to_clob;
end xx_otm_live_tracking_payload;
/
