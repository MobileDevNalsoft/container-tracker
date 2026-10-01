// Proves the Shipments register against the ORDS endpoint's real envelope
// (mocked with MSW): every row carries its shipment's details, and Track opens
// the live tracking screen for that container under a carrier inferred from
// the record — handing it the shipment to start hourly OTM tracking for, which
// that screen does only once its lookup succeeds (live-detail.test.tsx). The first fixture row is the XXOTM_SHIPMENTS_T sample row as
// XX_OTM_GET_DOOR_TO_DOOR_SHIPMENTS would print it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { JsonBodyType } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { backLinkFrom } from '@/shared/navigation/routes';
import type { OtmDoorToDoorShipmentDto } from '../api/otm-shipments.types';
import { useTrackingStore } from '../store/tracking-store';
import { startTrackingFrom } from './live-detail-nav';
import { ShipmentsPage } from './ShipmentsPage';

const ENDPOINT = 'http://localhost:3000/otm-api/getDoorToDoorShipments';
const START_ENDPOINT = 'http://localhost:3000/otm-api/startDoorToDoorTracking';

const SAMPLE: OtmDoorToDoorShipmentDto = {
  shipment_nbr: 'SH20260930-0009',
  shipment_name: 'DOOR_TO_DOOR',
  shipment_type: 'TRANSPORT',
  bu_type: 'FFD',
  ob_type: 'NON MONTHLY',
  booking_nbr: 'TEST',
  customer_name: 'MAERSK A/S',
  service_provider: 'BDL-FFD',
  container_nbr: 'MSCU3486464',
  container_type: '20GP',
  liner_name: 'A1464',
  voyage_nbr: 'TEST',
  source_location: 'INVTZ',
  dest_location: 'SAKAC',
  num_stops: 2,
  start_time: '2026-09-30T12:03:37.000Z',
  end_time: '2026-10-15T12:03:37.000Z',
  loaded_distance: 0,
  loaded_distance_uom: 'MI',
  total_weight: 2.205,
  total_weight_uom: 'LB',
  total_volume: 1,
  total_volume_uom: 'CUFT',
  package_count: 1,
  packaged_item: 'DEFAULT',
  trip_status: 'TRIP_NOT_STARTED',
  insert_date: '2026-09-30T09:03:41.000Z',
  update_date: '2026-09-30T09:03:41.000Z',
};

const FIXTURE: OtmDoorToDoorShipmentDto[] = [
  SAMPLE,
  // Owner prefix unknown to this app, but the customer IS a shipping line.
  {
    shipment_nbr: 'SH20260930-0010',
    shipment_name: 'DOOR_TO_DOOR',
    customer_name: 'MAERSK A/S',
    container_nbr: 'TEMU1234567',
    container_type: '40HC',
    trip_status: 'TRIP_STARTED',
    truck_nbr: 'TRK-4471',
    driver_name: 'Faisal Al-Harbi',
    latest_event_type: 'GATE IN',
    latest_event_date: '2026-09-30 14:05:00',
  },
  // No container on the shipment yet.
  { shipment_nbr: 'SH20260930-0011', shipment_name: 'DOOR_TO_DOOR', customer_name: 'Nalsoft Trading' },
  // A container, but nothing to infer a carrier from.
  { shipment_nbr: 'SH20260930-0012', shipment_name: 'DOOR_TO_DOOR', customer_name: 'Al Rajhi Logistics', container_nbr: 'TEMU7654321' },
];

const server = setupServer();

function serve(body: JsonBodyType, status = 200): void {
  server.use(http.get(ENDPOINT, () => HttpResponse.json(body, { status })));
}

function LiveRouteProbe(): React.ReactElement {
  const { shippingLine, no } = useParams();
  const state = useLocation().state as unknown;
  const back = backLinkFrom(state);
  return (
    <>
      <div>
        live tracking {shippingLine} {no} · back to {back?.backTo}
      </div>
      <div>start tracking for {startTrackingFrom(state) ?? 'none'}</div>
    </>
  );
}

function renderShipments(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/shipments']}>
        <Routes>
          <Route path="/shipments" element={<ShipmentsPage />} />
          <Route path="/live/:shippingLine/:no" element={<LiveRouteProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function rowFor(shipmentNbr: string): Promise<ReturnType<typeof within>> {
  return within((await screen.findByText(shipmentNbr)).closest('tr')!);
}

describe('ShipmentsPage', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
    useTrackingStore.setState({ toast: null, tracked: [], lookupNos: {}, autoOpenNo: null });
  });
  afterAll(() => {
    server.close();
  });

  it('renders one row per door-to-door shipment from ORDS, with its details alongside', async () => {
    serve({ response_code: 200, response_message: 'Success', data: FIXTURE });
    renderShipments();

    const row = await rowFor('SH20260930-0009');
    expect(row.getByText('MSCU 348 6464')).toBeInTheDocument();
    // The customer (MAERSK A/S) decides the carrier, not the MSCU prefix.
    expect(row.getByText('20GP · MAERSK')).toBeInTheDocument();
    expect(row.getByText('Liner A1464 · Voy TEST')).toBeInTheDocument();
    expect(row.getByText('BKG TEST')).toBeInTheDocument();
    expect(row.getByText('TRANSPORT · FFD · NON MONTHLY')).toBeInTheDocument();
    expect(row.getByText('MAERSK A/S')).toBeInTheDocument();
    expect(row.getByText('via BDL-FFD')).toBeInTheDocument();
    expect(row.getByText('INVTZ')).toBeInTheDocument();
    expect(row.getByText('SAKAC')).toBeInTheDocument();
    expect(row.getByText('2 stops')).toBeInTheDocument();
    expect(row.getByText('30 Sep → 15 Oct')).toBeInTheDocument();
    // DEFAULT is OTM's placeholder packaged item, so it is not shown as cargo.
    expect(row.getByText('1 package')).toBeInTheDocument();
    expect(row.getByText('2.205 LB · 1 CUFT')).toBeInTheDocument();
    expect(row.getByText('Not started')).toBeInTheDocument();

    const live = await rowFor('SH20260930-0010');
    expect(live.getByText('TRK-4471')).toBeInTheDocument();
    expect(live.getByText('Faisal Al-Harbi')).toBeInTheDocument();
    expect(live.getByText('In progress')).toBeInTheDocument();
    expect(live.getByText('Gate in · 30 Sep 14:05')).toBeInTheDocument();

    expect(screen.getAllByRole('row')).toHaveLength(FIXTURE.length + 1);
    expect(screen.getByText(/4 door-to-door shipments from OTM · 2 trackable live via JSONCargo/)).toBeInTheDocument();
  });

  it('opens the live tracking screen for the container, with the carrier its customer names', async () => {
    serve({ response_code: 200, data: FIXTURE });
    const user = userEvent.setup();
    renderShipments();

    await user.click(await screen.findByRole('button', { name: 'Track MSCU3486464' }));

    expect(await screen.findByText('live tracking MAERSK MSCU3486464 · back to /shipments')).toBeInTheDocument();
  });

  it('hands the live screen the shipment to start hourly tracking for, without starting it itself', async () => {
    serve({ response_code: 200, data: FIXTURE });
    let posts = 0;
    server.use(
      http.post(START_ENDPOINT, () => {
        posts++;
        return HttpResponse.json({ response_code: 200, data: {} });
      }),
    );
    const user = userEvent.setup();
    renderShipments();

    await user.click(await screen.findByRole('button', { name: 'Track MSCU3486464' }));

    expect(await screen.findByText('start tracking for SH20260930-0009')).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('adds the tracked container to the Track page’s recently-tracked list, with its shipment', async () => {
    serve({ response_code: 200, data: FIXTURE });
    const user = userEvent.setup();
    renderShipments();

    await user.click(await screen.findByRole('button', { name: 'Track MSCU3486464' }));

    expect(useTrackingStore.getState().tracked[0]).toMatchObject({
      no: 'MSCU3486464',
      shippingLine: 'MAERSK',
      shipment: { shipmentNbr: 'SH20260930-0009', customerName: 'MAERSK A/S', route: 'INVTZ → SAKAC' },
    });
  });

  it('uses the customer as the carrier when the container prefix is unknown too', async () => {
    serve({ response_code: 200, data: FIXTURE });
    const user = userEvent.setup();
    renderShipments();

    await user.click(await screen.findByRole('button', { name: 'Track TEMU1234567' }));

    expect(await screen.findByText('live tracking MAERSK TEMU1234567 · back to /shipments')).toBeInTheDocument();
  });

  it('disables Track, and says why, when there is no container or no carrier to query', async () => {
    serve({ response_code: 200, data: FIXTURE });
    renderShipments();

    const noContainer = await rowFor('SH20260930-0011');
    expect(noContainer.getByRole('button', { name: 'Track SH20260930-0011' })).toBeDisabled();
    expect(noContainer.getByText('No container yet')).toBeInTheDocument();

    const noCarrier = await rowFor('SH20260930-0012');
    expect(noCarrier.getByRole('button', { name: 'Track TEMU7654321' })).toBeDisabled();
    expect(noCarrier.getByText('Carrier unknown')).toBeInTheDocument();
  });

  it('filters by shipment, spaced container number or driver, and says when nothing matches', async () => {
    serve({ response_code: 200, data: FIXTURE });
    const user = userEvent.setup();
    renderShipments();
    const search = await screen.findByRole('textbox', { name: 'Search shipments' });
    await screen.findByText('SH20260930-0009');

    await user.type(search, 'MSCU 348');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('SH20260930-0009')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'faisal');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('SH20260930-0010')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'nothing like this');
    expect(screen.getByText('No shipments match “nothing like this”.')).toBeInTheDocument();
    expect(screen.getByText(`0 of ${FIXTURE.length} shown`)).toBeInTheDocument();
  });

  it('treats the procedure’s 404 as an empty list, not an error', async () => {
    serve({ response_code: 404, response_message: 'No door-to-door shipments found', data: [] });
    renderShipments();

    expect(await screen.findByText('No door-to-door shipments yet.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the procedure’s own error message when it answers 500 inside an HTTP 200', async () => {
    serve({ response_code: 500, response_message: 'Error: ORA-00942: table or view does not exist', data: [] });
    renderShipments();

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: ORA-00942: table or view does not exist');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('says the endpoint is not deployed when ORDS itself 404s', async () => {
    serve({ code: 'NotFound', message: 'The request could not be mapped to any database object' }, 404);
    renderShipments();

    expect(await screen.findByRole('alert')).toHaveTextContent(/getDoorToDoorShipments is not deployed on ORDS yet/);
  });

  it('surfaces a proxy configuration error verbatim', async () => {
    serve({ error: { message: 'The ORDS proxy is not configured — set ORDS_BASE_URL on the server.' } }, 500);
    renderShipments();

    expect(await screen.findByRole('alert')).toHaveTextContent('The ORDS proxy is not configured — set ORDS_BASE_URL on the server.');
  });
});
