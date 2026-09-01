// Proves the "bill of lading" search mode's list screen: it fetches the
// containers JSONCargo associates with a B/L (mocked, since jsoncargo.test.ts
// already covers the API function itself) and lets the user open one for its
// live tracking. A real B/L with associated containers was never available
// to test against the live API (see jsoncargo.types.ts's JsonCargoBolDto
// comment), so this suite is honest that the SUCCESS shape is asserted
// against JSONCargo's documented fields, not a confirmed live response —
// only the trailing-slash/shipping_line/{data:...} envelope and the 404
// error shape were confirmed live (see jsoncargo.test.ts).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BillOfLadingPage } from './BillOfLadingPage';

const server = setupServer();

function renderBolPage(path: string): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/bol/:shippingLine/:bl" element={<BillOfLadingPage />} />
          <Route path="/live/:shippingLine/:no" element={<div>live detail for the picked container</div>} />
          <Route path="/" element={<div>track page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('BillOfLadingPage', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  it('lists every container with its own live status, and opens one for its full detail', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/bol/:bl/', ({ params, request }) => {
        expect(params.bl).toBe('MEDUSH1240977');
        expect(new URL(request.url).searchParams.get('shipping_line')).toBe('MSC');
        return HttpResponse.json({
          data: {
            bill_of_lading: 'MEDUSH1240977',
            shipping_line_name: 'MSC',
            associated_container_numbers: ['MSCU7314020', 'MEDU1234567'],
          },
        });
      }),
      // Each row does its own real container lookup — the B/L endpoint only
      // ever returns bare numbers, never status/vessel/ETA.
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/:no/', ({ params }) => {
        if (params.no === 'MSCU7314020') {
          return HttpResponse.json({ data: { container_status: 'On water', current_vessel_name: 'MSC SEATTLE' } });
        }
        return HttpResponse.json({ data: { container_status: 'Gate out full', last_vessel_name: 'MSC ALIYA' } });
      }),
    );

    const user = userEvent.setup();
    renderBolPage('/bol/MSC/MEDUSH1240977');

    expect(await screen.findByText('2 CONTAINERS ON THIS BILL OF LADING')).toBeInTheDocument();
    expect(screen.getByText('MSCU 731 4020')).toBeInTheDocument();
    expect(screen.getByText('MEDU 123 4567')).toBeInTheDocument();

    // Each row's own live details render inline, not just the bare number.
    expect(await screen.findByText('On water')).toBeInTheDocument();
    expect(screen.getByText('MSC SEATTLE')).toBeInTheDocument();
    expect(screen.getByText('Gate out full')).toBeInTheDocument();
    expect(screen.getByText('MSC ALIYA')).toBeInTheDocument();

    const viewLinks = await screen.findAllByText(/View full detail/);
    await user.click(viewLinks[0]!);
    expect(await screen.findByText('live detail for the picked container')).toBeInTheDocument();
  });

  it('shows a real API error inline when the bill of lading is not found', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/bol/:bl/', () =>
        HttpResponse.json(
          {
            error: {
              title: 'Response error',
              details: 'Could not retrieve container ids for Bill of Lading MEDUSH1240977. Please check for typos and try again.',
            },
          },
          { status: 404 },
        ),
      ),
    );

    renderBolPage('/bol/MSC/MEDUSH1240977');

    expect(
      await screen.findByText('Could not retrieve container ids for Bill of Lading MEDUSH1240977. Please check for typos and try again.'),
    ).toBeInTheDocument();
  });

  it('shows an empty-result message when the carrier returns zero containers', async () => {
    server.use(
      http.get('http://localhost:3000/jsoncargo-api/api/v1/containers/bol/:bl/', () =>
        HttpResponse.json({ data: { bill_of_lading: 'MEDUSH1240977', associated_container_numbers: [] } }),
      ),
    );

    renderBolPage('/bol/MSC/MEDUSH1240977');

    expect(await screen.findByText(/returned no containers for this bill of lading/)).toBeInTheDocument();
  });

  it('redirects home for an unsupported shipping line in the route', () => {
    renderBolPage('/bol/NOT_A_LINE/MEDUSH1240977');
    expect(screen.getByText('track page')).toBeInTheDocument();
  });
});
