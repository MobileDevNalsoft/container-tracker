// Proves the live detail page's full chain renders: container lookup ->
// vessel-name resolution -> map iframe pointed at the real lat/lon.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { InitialEntry } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LiveDetailPage } from './LiveDetailPage';

// happy-dom actually performs the network fetch for a mounted <iframe src>,
// same-origin or not. Leaving /voyage-map.html unhandled means that fetch
// gets aborted mid-flight when the test unmounts (cleanup()) while MSW's
// node interceptor is watching it — which crashes the worker at the
// libuv level (a real bug in that interaction, not in this app's code).
// Giving it a trivial 200 lets the fetch resolve normally instead.
const server = setupServer(http.get('http://localhost:3000/voyage-map.html', () => HttpResponse.text('<html></html>')));

function renderAt(entry: InitialEntry): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/live/:shippingLine/:no" element={<LiveDetailPage />} />
          <Route path="/bol/:shippingLine/:bl" element={<div>bill of lading list screen</div>} />
          <Route path="/shipments" element={<div>shipments screen</div>} />
          <Route path="/" element={<div>track screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LiveDetailPage', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('resolves the container, resolves the vessel position, and points the map at it', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({
          data: {
            container_status: 'Empty received at CY',
            last_vessel_name: 'MSC ALIYA',
            loading_port: 'Aliaga, TR',
            discharging_port: 'Jeddah, SA',
          },
        }),
      ),
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/finder', () =>
        HttpResponse.json({ data: [{ uuid: 'u-1', name: 'MSC ALIYA', imo: '9842097' }], pagination: { total: 1 } }),
      ),
      http.get('http://localhost:3000/jsoncargo-api/api/v1/vessel/basic', () =>
        HttpResponse.json({ data: { name: 'MSC ALIYA', imo: '9842097', lat: 14.774303, lon: -62.526375, speed: 16.8 } }),
      ),
    );

    renderAt('/live/MSC/BMOU2118524');

    expect(await screen.findByText('Empty received at CY')).toBeInTheDocument();
    expect(screen.getByText('Aliaga, TR')).toBeInTheDocument();

    const iframe = await screen.findByTitle('Live vessel position');
    const src = iframe.getAttribute('src') ?? '';
    expect(src).toContain('lat=14.774303');
    expect(src).toContain('lon=-62.526375');
    expect(src).toContain('name=MSC+ALIYA');
  });

  it('explains when the container has no vessel to plot', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'Booking confirmed' } }),
      ),
    );

    renderAt('/live/MSC/BOGU0000000');

    expect(await screen.findByText('Booking confirmed')).toBeInTheDocument();
    expect(screen.getByText(/No vessel reported for this container yet/)).toBeInTheDocument();
  });

  it('shows the bill of lading is not reported, rather than silently hiding the field, when the carrier omits it', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'Container Arrival' } }),
      ),
    );

    renderAt('/live/MAERSK/MRKU1234567');

    expect(await screen.findByText('Container Arrival')).toBeInTheDocument();
    expect(screen.getByText('Not reported by MAERSK for this container')).toBeInTheDocument();
  });

  it('links the bill of lading to its container list when the carrier does report one', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'On water', bill_of_lading: 'MEDUSH1240977' } }),
      ),
    );

    const user = userEvent.setup();
    renderAt('/live/MSC/MSCU7314020');

    const bolLink = await screen.findByText('MEDUSH1240977');
    await user.click(bolLink);

    expect(await screen.findByText('bill of lading list screen')).toBeInTheDocument();
  });

  it('goes back to Track by default', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'On water' } }),
      ),
    );

    const user = userEvent.setup();
    renderAt('/live/MSC/MSCU7314020');

    await user.click(screen.getByRole('button', { name: 'Track a container' }));

    expect(await screen.findByText('track screen')).toBeInTheDocument();
  });

  it('goes back to the screen that opened it when handed a back link, and keeps it across a carrier change', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'On water' } }),
      ),
    );

    const user = userEvent.setup();
    renderAt({ pathname: '/live/MSC/MSCU7314020', state: { backTo: '/shipments', backLabel: 'Shipments' } });

    await user.selectOptions(await screen.findByRole('combobox'), 'MAERSK');
    await user.click(screen.getByRole('button', { name: 'Shipments' }));

    expect(await screen.findByText('shipments screen')).toBeInTheDocument();
  });
});
