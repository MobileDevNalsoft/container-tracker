// Proves the actual UI wiring for the JSONCargo live-lookup path: typing a
// number that isn't in the sample dataset but resolves to a supported real
// carrier triggers a real (mocked) HTTP call and renders its result — not
// just that the API client function works in isolation (jsoncargo.test.ts
// already covers that).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkDigit } from '../domain/format';
import { SEED_REQS } from '../domain/containers-data';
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
    useTrackingStore.setState({
      reqs: SEED_REQS,
      trackError: null,
      trackFix: null,
      toast: null,
      subscriptions: {},
      liveNavigatedIds: {},
    });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('routes an unrecognized-but-supported-carrier number to a real JSONCargo lookup', async () => {
    // A valid MSC-prefixed number that is NOT one of the 12 bundled sample
    // containers (c1 is MSCU7314020) — computed, not hand-picked, so the
    // check digit is guaranteed valid.
    const head = 'MSCU1002003';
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

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU7314020/), liveNumber);
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('LIVE · JSONCARGO')).toBeInTheDocument();
    expect(await screen.findByText('MSC FLORENTIA · 019W')).toBeInTheDocument();
    expect(screen.getByText('Loaded on vessel')).toBeInTheDocument();
  });

  it('navigates straight to the live detail page once a fresh search resolves, instead of staying on the Track page', async () => {
    const head = 'MSCU3002003';
    const liveNumber = head + String(checkDigit(head));

    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', () =>
        HttpResponse.json({ data: { container_status: 'Loaded on vessel', current_vessel_name: 'MSC FLORENTIA' } }),
      ),
    );

    const user = userEvent.setup();
    renderTrackPageWithLiveRoute();

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU7314020/), liveNumber);
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('live detail page opened')).toBeInTheDocument();
  });

  it('shows a real API error inline when the live lookup fails', async () => {
    const head = 'MSCU2002003';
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

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU7314020/), liveNumber);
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

    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU7314020/), 'BMOU2118524');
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
    await user.type(screen.getByPlaceholderText(/e\.g\. MSCU7314020/), 'BMOU2118524');
    await user.click(screen.getByRole('button', { name: /track shipment/i }));

    expect(await screen.findByText('Empty received at CY')).toBeInTheDocument();
    expect(requestedShippingLine).toBe('MSC');
    expect(screen.queryByText(/wrong carrier/)).not.toBeInTheDocument();
    // The correction dropdown on the resulting card reflects the deliberate
    // pick, not a guess that happened to also land on MSC.
    expect(screen.getByRole('combobox', { name: /Correct the carrier/ })).toHaveValue('MSC');
  });
});
