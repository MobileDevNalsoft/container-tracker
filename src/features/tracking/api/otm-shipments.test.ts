import { describe, expect, it } from 'vitest';
import { guessShippingLine, parseOtmTimestamp, toOtmShipment } from './otm-shipments.transformers';

describe('parseOtmTimestamp', () => {
  const expected = Date.UTC(2026, 8, 30, 12, 3, 37);

  it.each([
    ['apex_json ISO output', '2026-09-30T12:03:37.000Z'],
    ['the table export form', '2026-09-30 12:03:37.000 +0000'],
    ['a colon offset', '2026-09-30T15:03:37+03:00'],
    ['zone-less event text, read as UTC', '2026-09-30 12:03:37'],
  ])('reads %s', (_label, raw) => {
    expect(parseOtmTimestamp(raw)).toBe(expected);
  });

  it('returns null for anything else rather than guessing', () => {
    expect(parseOtmTimestamp(undefined)).toBeNull();
    expect(parseOtmTimestamp('30-SEP-26')).toBeNull();
    expect(parseOtmTimestamp('2026-13-45 99:99:99')).toBeNull();
  });
});

describe('guessShippingLine', () => {
  it('takes the carrier from the customer, whatever the container prefix says', () => {
    expect(guessShippingLine('TCLU2763756', 'MSC')).toBe('MSC');
    expect(guessShippingLine('FCIU5940327', 'MSC')).toBe('MSC');
    expect(guessShippingLine('MSCU3486464', 'MAERSK A/S')).toBe('MAERSK');
    expect(guessShippingLine('FFAU4917990', 'CMA CGM')).toBe('CMA_CGM');
    expect(guessShippingLine(null, 'Hapag-Lloyd AG')).toBe('HAPAG_LLOYD');
  });

  it('uses only the customer when there is one: a customer that is not a shipping line gives no guess', () => {
    expect(guessShippingLine('MSCU3486464', 'Nalsoft Trading')).toBeNull();
  });

  it('falls back to the owner prefix only when the shipment has no customer', () => {
    expect(guessShippingLine('TCLU2763756', null)).toBe('ONE');
    expect(guessShippingLine('MSCU3486464', '   ')).toBe('MSC');
  });

  it('does not read a bare "ONE" in a company name as Ocean Network Express', () => {
    expect(guessShippingLine('TEMU1234567', 'ONE STOP LOGISTICS')).toBeNull();
  });

  it('does not guess for carriers JSONCargo cannot query', () => {
    expect(guessShippingLine('OOLU5173900', null)).toBeNull();
  });
});

describe('toOtmShipment', () => {
  it('normalises numbers written as text and container numbers written with spaces', () => {
    const s = toOtmShipment({
      shipment_nbr: 'SH1',
      container_nbr: ' mscu 348-6464 ',
      num_stops: '2',
      total_weight: '2.205',
      total_weight_uom: 'LB',
      package_count: 'n/a',
    });
    expect(s.containerNbr).toBe('MSCU3486464');
    expect(s.numStops).toBe(2);
    expect(s.weight).toEqual({ value: 2.205, unit: 'LB' });
    expect(s.packageCount).toBeNull();
    expect(s.volume).toBeNull();
  });

  it('keeps a latest event even when its date cannot be read', () => {
    expect(toOtmShipment({ shipment_nbr: 'SH1', latest_event_type: 'GATE IN', latest_event_date: 'garbled' }).latestEvent).toEqual({
      type: 'GATE IN',
      at: null,
    });
  });
});
