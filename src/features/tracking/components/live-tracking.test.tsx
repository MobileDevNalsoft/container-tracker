// Proves the actual UI wiring for the Track page: every search is a real
// (mocked) JSONCargo lookup rendered on a "Recently tracked" card, and those
// cards are saved in this browser and shown again later WITHOUT another call
// — not just that the API client function works in isolation
// (jsoncargo.test.ts already covers that).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkDigit } from '../domain/format';
import { StorageKeys } from '@/shared/storage/storage-keys';
import { useTrackingStore } from '../store/tracking-store';
import { TrackPage } from './TrackPage';

const server = setupServer();

function renderTrackPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <TrackPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Unlike `renderTrackPage`, this actually wires up a `/live/:shippingLine/:no`
 * route so a real navigation away from the Track page is observable — the
 * bare `renderTrackPage` helper has no such route, so a `navigate()` call
 * there only changes the in-memory history silently, without proving
 * anything actually left the page. */
function renderTrackPageWithLiveRoute(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<TrackPage />} />
          <Route path="/live/:shippingLine/:no" element={<div>live detail page opened</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('live carrier lookup on the Track page', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  beforeEach(() => {
    // The tracking store is a module singleton — reset it so one test's
    // submitted request can't linger into the next.
    useTrackingStore.setState({ tracked: [], lookupNos: {}, autoOpenNo: null, trackError: null, trackFix: null, toast: null, subscriptions: {} });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('routes a supported-carrier number to a real JSONCargo lookup', async () => {
    // Computed, not hand-picked, so the check digit is guaranteed valid.
    const head = 'MSCU100200';
    const liveNumber = head + String(checkDigit(head));

    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ params }) => {
        expect(params.no).toBe(liveNumber);
        return HttpResponse.json({
          data: {
            container_status: 'Loaded on vessel',
            current_vessel_name: 'MSC FLORENTIA',
            current_voyage_number: '019W',
            eta_final_destination: '2026-09-01T00:00:00Z',
          },
        });
      }),
    );

    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), liveNumber);
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('MSC FLORENTIA · 019W')).toBeInTheDocument();
    expect(screen.getByText('Loaded on vessel')).toBeInTheDocument();
  });

  it('navigates straight to the live detail page once a fresh search resolves, instead of staying on the Track page', async () => {
    const head = 'MSCU300200';
    const liveNumber = head + String(checkDigit(head));

    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'Loaded on vessel', current_vessel_name: 'MSC FLORENTIA' } }),
      ),
    );

    const user = userEvent.setup();
    renderTrackPageWithLiveRoute();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), liveNumber);
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('live detail page opened')).toBeInTheDocument();
  });

  it('shows a real API error inline when the live lookup fails', async () => {
    const head = 'MSCU200200';
    const liveNumber = head + String(checkDigit(head));

    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        // Real shape confirmed live: {"error":{"title":...}}, never
        // {"message":...}.
        HttpResponse.json({ error: { title: 'Container not found' } }, { status: 404 }),
      ),
    );

    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), liveNumber);
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('Container not found', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('lets the user correct a wrong carrier guess when the API returns an empty 200', async () => {
    // Real scenario: BMOU's owner prefix maps to CMA CGM in this app's
    // table, but this specific container is actually MSC — confirmed against
    // the real API, which returns HTTP 200 with an empty record for the
    // wrong carrier rather than a 404.
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ request }) => {
        const shippingLine = new URL(request.url).searchParams.get('shipping_line');
        if (shippingLine === 'MSC') {
          return HttpResponse.json({
            data: {
              container_status: 'Empty received at CY',
              last_vessel_name: 'MSC ALIYA',
              loading_port: 'Aliaga, TR',
              discharging_port: 'Jeddah, SA',
            },
          });
        }
        // CMA_CGM (the wrong guess) — the real "empty" shape.
        return HttpResponse.json({
          data: { container_type: '', container_status: null, shipped_from: 'None None None' },
        });
      }),
    );

    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), 'BMOU2118524');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText(/wrong carrier/)).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: /Correct the carrier/ }), 'MSC');

    expect(await screen.findByText('Empty received at CY')).toBeInTheDocument();
    expect(screen.getByText('MSC ALIYA')).toBeInTheDocument();
    expect(screen.queryByText(/wrong carrier/)).not.toBeInTheDocument();
  });

  it('queries the exact carrier when picked before search, instead of guessing from the prefix', async () => {
    // BMOU's owner prefix guesses CMA CGM in this app's table, but this
    // container is really MSC's — the whole reason for offering the picker.
    // Picking MSC up front must go straight to a real MSC query with no
    // CMA_CGM request or "wrong carrier" detour in between.
    let requestedShippingLine: string | null = null;
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ request }) => {
        requestedShippingLine = new URL(request.url).searchParams.get('shipping_line');
        return HttpResponse.json({
          data: { container_status: 'Empty received at CY', last_vessel_name: 'MSC ALIYA' },
        });
      }),
    );

    const user = userEvent.setup();
    renderTrackPage();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Carrier for this search (optional)' }), 'MSC');
    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), 'BMOU2118524');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('Empty received at CY')).toBeInTheDocument();
    expect(requestedShippingLine).toBe('MSC');
    expect(screen.queryByText(/wrong carrier/)).not.toBeInTheDocument();
    // The correction dropdown on the resulting card reflects the deliberate
    // pick, not a guess that happened to also land on MSC.
    expect(screen.getByRole('combobox', { name: /Correct the carrier/ })).toHaveValue('MSC');
  });

  it('looks a number up live even when it is one of the demo pages’ sample containers', async () => {
    // MSCU7314020 is sample container c1 — it used to open the made-up sample
    // detail page instead of asking the carrier.
    let requested: string | undefined;
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ params }) => {
        requested = params.no as string;
        return HttpResponse.json({ data: { container_status: 'Gate out' } });
      }),
    );
    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), 'MSCU7314020');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('Gate out')).toBeInTheDocument();
    expect(requested).toBe('MSCU7314020');
  });

  it('turns away a number that is not a container number, pointing at the bill of lading tab', async () => {
    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), 'MEDUSH1240977');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText(/"MEDUSH1240977" is not a container number.*Bill of lading tab/)).toBeInTheDocument();
    expect(useTrackingStore.getState().tracked).toEqual([]);
  });

  it('says so when nothing has been tracked yet', () => {
    renderTrackPage();
    expect(screen.getByText(/No containers tracked yet/)).toBeInTheDocument();
    expect(screen.getByText('0 containers')).toBeInTheDocument();
  });

  it('saves a looked-up container in this browser, status included', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'Empty received at CY', last_vessel_name: 'MSC VIRGINIA', last_voyage_number: 'IS636R' } }),
      ),
    );
    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), 'MSCU3486464');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));
    expect(await screen.findByText('Empty received at CY')).toBeInTheDocument();

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(StorageKeys.recentlyTracked) ?? '{}') as {
        state?: { tracked?: Array<{ no: string; shippingLine: string; snapshot?: { status: string; vessel: string } }> };
      };
      expect(saved.state?.tracked?.[0]).toMatchObject({
        no: 'MSCU3486464',
        shippingLine: 'MSC',
        snapshot: { status: 'Empty received at CY', vessel: 'MSC VIRGINIA · IS636R' },
      });
    });
  });

  it('shows a saved card’s last status without calling JSONCargo, and only re-queries on Refresh', async () => {
    let calls = 0;
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () => {
        calls++;
        return HttpResponse.json({ data: { container_status: 'Gate out full' } });
      }),
    );
    // What a reload brings back: the saved list, no session lookups.
    useTrackingStore.setState({
      tracked: [
        {
          no: 'MSCU3486464',
          shippingLine: 'MSC',
          lineSource: 'guessed',
          trackedAt: Date.UTC(2026, 8, 30, 9, 0),
          shipment: { shipmentNbr: 'SH20260930-0009', customerName: 'MAERSK A/S', route: 'INVTZ → SAKAC' },
          snapshot: {
            status: 'Empty returned by Truck',
            eta: '2026-09-24',
            vessel: 'MSC VIRGINIA',
            lastLocation: 'Jeddah, SA',
            nextLocation: null,
            lastUpdated: '2026-09-30 06:30',
            capturedAt: Date.UTC(2026, 8, 30, 9, 5),
          },
        },
      ],
    });
    const user = userEvent.setup();
    renderTrackPage();

    expect(screen.getByText('Empty returned by Truck')).toBeInTheDocument();
    expect(screen.getByText('SH20260930-0009')).toBeInTheDocument();
    expect(screen.getByText('MAERSK A/S · INVTZ → SAKAC')).toBeInTheDocument();
    expect(screen.getByText(/^as of /)).toBeInTheDocument();
    expect(calls).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Refresh MSCU3486464' }));

    expect(await screen.findByText('Gate out full')).toBeInTheDocument();
    expect(calls).toBe(1);
    // A refresh is not a new search: it must not whisk the user off the page.
    expect(useTrackingStore.getState().autoOpenNo).toBeNull();
  });

  it('removes a card', async () => {
    useTrackingStore.setState({
      tracked: [{ no: 'MSCU3486464', shippingLine: 'MSC', lineSource: 'guessed', trackedAt: Date.now() }],
    });
    const user = userEvent.setup();
    renderTrackPage();

    await user.click(screen.getByRole('button', { name: 'Remove MSCU3486464' }));

    expect(screen.getByText(/No containers tracked yet/)).toBeInTheDocument();
  });

  it('asks for the carrier when the owner prefix names none, instead of guessing', async () => {
    const head = 'TEMU123456';
    const user = userEvent.setup();
    renderTrackPage();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU3486464/), head + String(checkDigit(head)));
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText(/carrier couldn.t be guessed/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Correct the carrier/ })).toHaveValue('');
  });
});
