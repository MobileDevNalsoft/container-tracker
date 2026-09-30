// Smoke tests proving each screen actually RENDERS without throwing — tsc and
// eslint only prove the code compiles and lints, neither renders anything, so
// neither would have caught a runtime-only defect (e.g. a bad property access
// on a happy-path branch tsc's `!` assertions had already trusted).
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DetailPage } from './DetailPage';
import { ExceptionsPage } from './ExceptionsPage';
import { HistoryPage } from './HistoryPage';
import { MapPage } from './MapPage';
import { SharePage } from './SharePage';
import { TrackingShell } from './TrackingShell';
import { TrackPage } from './TrackPage';

function renderAt(path: string, element: React.ReactElement, routePath = path): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={routePath} element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('tracking screens', () => {
  it('renders the track/add landing page', () => {
    renderAt('/', <TrackPage />);
    expect(screen.getByText(/Track any container\./)).toBeInTheDocument();
  });

  it('renders the tracking history dashboard with sample rows', () => {
    renderAt('/history', <HistoryPage />);
    expect(screen.getByRole('heading', { name: 'Tracking history' })).toBeInTheDocument();
    expect(screen.getAllByText('MSCU 731 4020').length).toBeGreaterThan(0);
  });

  it('renders a container detail page for a known id', () => {
    renderAt('/tracking/c1', <DetailPage />, '/tracking/:id');
    expect(screen.getByText('MSCU 731 4020')).toBeInTheDocument();
    expect(screen.getByText('Container lifecycle')).toBeInTheDocument();
  });

  it('renders the exceptions screen grouped by severity', () => {
    renderAt('/exceptions', <ExceptionsPage />);
    expect(screen.getByRole('heading', { name: 'Exceptions' })).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('renders the live map screen', () => {
    renderAt('/map', <MapPage />);
    expect(screen.getByText('ON THE WATER')).toBeInTheDocument();
  });

  it('renders the public share preview', () => {
    renderAt('/share', <SharePage />);
    expect(screen.getByText('Your container is on the water')).toBeInTheDocument();
  });

  it('renders the persistent shell with its nav and outlet content', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<TrackingShell />}>
            <Route index element={<div>outlet content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('NALSOFT')).toBeInTheDocument();
    expect(screen.getByText('outlet content')).toBeInTheDocument();
  });

  it('expands a multi-source reconciliation panel and switches the lifecycle tab', async () => {
    const user = userEvent.setup();
    renderAt('/tracking/c1', <DetailPage />, '/tracking/:id');

    // c1's "Sailed from origin" milestone carries recon data (AIS vs Carrier).
    const reconToggle = screen.getByRole('button', { name: /2 sources/ });
    await user.click(reconToggle);
    expect(screen.getByText('Reported by 2 sources')).toBeInTheDocument();
    expect(screen.getByText('used as truth')).toBeInTheDocument();

    // Switching to "Milestones" hides inserted waypoint/berth notes, not the
    // official milestone the recon panel is attached to — it should survive.
    await user.click(screen.getByRole('button', { name: 'Milestones' }));
    expect(screen.getByText('Reported by 2 sources')).toBeInTheDocument();
  });

  it('trims the header down to the wordmark and profile menu — no search, live badge, bell, or add-tracking button', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<TrackingShell />}>
            <Route index element={<div>outlet content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByPlaceholderText(/Search container/)).not.toBeInTheDocument();
    expect(screen.queryByText(/LIVE · synced/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Add tracking/)).not.toBeInTheDocument();
    expect(screen.getByText('Rohan Kapoor')).toBeInTheDocument();
  });

  it('opens the Shipments register from the header, and marks it as the current page there', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<TrackingShell />}>
            <Route index element={<div>outlet content</div>} />
            <Route path="/shipments" element={<div>shipments register</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const shipmentsBtn = screen.getByRole('button', { name: 'Shipments' });
    expect(shipmentsBtn).not.toHaveAttribute('aria-current');
    await user.click(shipmentsBtn);

    expect(await screen.findByText('shipments register')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Shipments' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens the profile menu and logs out on click, closing the menu and flashing a toast', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<TrackingShell />}>
            <Route index element={<div>outlet content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: /Log out/ })).not.toBeInTheDocument();
    await user.click(screen.getByText('Rohan Kapoor'));

    const logoutBtn = screen.getByRole('button', { name: /Log out/ });
    expect(logoutBtn).toBeInTheDocument();
    await user.click(logoutBtn);

    expect(await screen.findByText('Logged out')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Log out/ })).not.toBeInTheDocument();
  });

  it('closes the profile menu when clicking outside it', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<TrackingShell />}>
            <Route index element={<div>outlet content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByText('Rohan Kapoor'));
    expect(screen.getByRole('button', { name: /Log out/ })).toBeInTheDocument();

    await user.click(screen.getByText('outlet content'));
    expect(screen.queryByRole('button', { name: /Log out/ })).not.toBeInTheDocument();
  });
});
