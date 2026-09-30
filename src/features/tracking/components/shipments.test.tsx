// Proves the Shipments register: every container row carries its shipment's
// details, and Track opens the live tracking screen for that exact container
// number under the carrier named on the shipment record — not a guess.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router';
import { describe, expect, it } from 'vitest';
import { backLinkFrom } from '@/shared/navigation/routes';
import { CONTAINERS } from '../domain/containers-data';
import { ShipmentsPage } from './ShipmentsPage';

function LiveRouteProbe(): React.ReactElement {
  const { shippingLine, no } = useParams();
  const back = backLinkFrom(useLocation().state);
  return (
    <div>
      live tracking {shippingLine} {no} · back to {back?.backTo}
    </div>
  );
}

function renderShipments(): void {
  render(
    <MemoryRouter initialEntries={['/shipments']}>
      <Routes>
        <Route path="/shipments" element={<ShipmentsPage />} />
        <Route path="/live/:shippingLine/:no" element={<LiveRouteProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function rowFor(containerNo: string): HTMLElement {
  return screen.getByRole('button', { name: `Track ${containerNo}` }).closest('tr')!;
}

describe('ShipmentsPage', () => {
  it('lists one row per container, with its shipment details alongside', () => {
    renderShipments();

    expect(screen.getByRole('heading', { name: 'Shipments' })).toBeInTheDocument();
    // +1 for the header row.
    expect(screen.getAllByRole('row')).toHaveLength(CONTAINERS.length + 1);

    const row = within(rowFor('MSCU7314020'));
    expect(row.getByText('MSCU 731 4020')).toBeInTheDocument();
    expect(row.getByText('MEDUSH1240977')).toBeInTheDocument();
    expect(row.getByText('BKG 231EU7740021')).toBeInTheDocument();
    expect(row.getByText('Yantai Forged Components Ltd')).toBeInTheDocument();
    expect(row.getByText('Sundaram Auto Systems, Gurugram')).toBeInTheDocument();
    expect(row.getByText('MSC SEATTLE')).toBeInTheDocument();
    expect(row.getByText('via SGSIN')).toBeInTheDocument();
  });

  it('opens the live tracking screen for that container, under the carrier on the shipment record', async () => {
    const user = userEvent.setup();
    renderShipments();

    await user.click(screen.getByRole('button', { name: 'Track MSCU7314020' }));

    expect(await screen.findByText('live tracking MSC MSCU7314020 · back to /shipments')).toBeInTheDocument();
  });

  it('maps a record carrier whose name differs from its JSONCargo shipping line', async () => {
    const user = userEvent.setup();
    renderShipments();

    await user.click(screen.getByRole('button', { name: 'Track HLXU8829319' }));

    expect(await screen.findByText('live tracking HAPAG_LLOYD HLXU8829319 · back to /shipments')).toBeInTheDocument();
  });

  it('disables Track for carriers JSONCargo has no live feed for', () => {
    renderShipments();

    expect(screen.getByRole('button', { name: 'Track OOLU5173900' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Track SUDU6904410' })).toBeDisabled();
    expect(screen.getAllByText('No live feed')).toHaveLength(2);
  });

  it('filters by bill of lading, spaced container number or party, and says when nothing matches', async () => {
    const user = userEvent.setup();
    renderShipments();
    const search = screen.getByRole('textbox', { name: 'Search shipments' });

    await user.type(search, 'hlcuham');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(rowFor('HLXU8829319')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'EGHU 903');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(rowFor('EGHU9033477')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'Hollandia');
    expect(rowFor('CMAU2049180')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'nothing like this');
    expect(screen.getByText('No shipments match “nothing like this”.')).toBeInTheDocument();
    expect(screen.getByText(`0 of ${CONTAINERS.length} shown`)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByRole('row')).toHaveLength(CONTAINERS.length + 1);
  });
});
