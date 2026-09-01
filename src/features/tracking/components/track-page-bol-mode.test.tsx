// Proves the container-number vs bill-of-lading mode switch on the Track
// page: which fields show in each mode, that a bill-of-lading submission
// validates carrier + number before navigating, and that a valid submission
// takes the user to the bill-of-lading list screen (BillOfLadingPage itself
// covers what renders there — see bill-of-lading.test.tsx).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { SEED_REQS } from '../domain/containers-data';
import { useTrackingStore } from '../store/tracking-store';
import { TrackPage } from './TrackPage';

function renderTrackPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<TrackPage />} />
          <Route path="/bol/:shippingLine/:bl" element={<div>bill of lading list screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('container number vs bill of lading mode on the Track page', () => {
  beforeEach(() => {
    useTrackingStore.setState({
      reqs: SEED_REQS,
      trackError: null,
      trackFix: null,
      toast: null,
      subscriptions: {},
      liveNavigatedIds: {},
    });
  });

  it('defaults to container-number mode', () => {
    renderTrackPage();
    expect(screen.getByPlaceholderText(/e\.g\. MSCU7314020/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/^e\.g\. MEDUSH1240977$/)).not.toBeInTheDocument();
  });

  it('switches to a carrier + bill-of-lading-number form in bill of lading mode', async () => {
    const user = userEvent.setup();
    renderTrackPage();

    await user.click(screen.getByRole('button', { name: 'Bill of lading' }));

    expect(screen.queryByPlaceholderText(/e\.g\. MSCU7314020/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/^e\.g\. MEDUSH1240977$/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Carrier for this bill of lading/ })).toBeInTheDocument();
    // No auto-detect option for a B/L — an exact carrier is required.
    expect(screen.queryByText('Auto-detect carrier')).not.toBeInTheDocument();
  });

  it('requires an explicit carrier before submitting a bill of lading number', async () => {
    const user = userEvent.setup();
    renderTrackPage();

    await user.click(screen.getByRole('button', { name: 'Bill of lading' }));
    await user.type(screen.getByPlaceholderText(/^e\.g\. MEDUSH1240977$/), 'MEDUSH1240977');
    await user.click(screen.getByRole('button', { name: 'List containers' }));

    expect(await screen.findByText(/Pick the carrier this bill of lading was issued by/)).toBeInTheDocument();
    expect(screen.queryByText('bill of lading list screen')).not.toBeInTheDocument();
  });

  it('navigates to the bill-of-lading list screen once carrier and number are both given', async () => {
    const user = userEvent.setup();
    renderTrackPage();

    await user.click(screen.getByRole('button', { name: 'Bill of lading' }));
    await user.selectOptions(screen.getByRole('combobox', { name: /Carrier for this bill of lading/ }), 'MSC');
    await user.type(screen.getByPlaceholderText(/^e\.g\. MEDUSH1240977$/), 'medush1240977');
    await user.click(screen.getByRole('button', { name: 'List containers' }));

    expect(await screen.findByText('bill of lading list screen')).toBeInTheDocument();
  });
});
