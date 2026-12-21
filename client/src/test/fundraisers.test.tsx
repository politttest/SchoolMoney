import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { db } from '../mocks/db';
import { findHeading, money, renderApp } from './utils';

const theatrePath = async (user: ReturnType<typeof renderApp>['user']) => {
  await user.click(await screen.findByRole('link', { name: 'Spektakl w teatrze lalek' }));
  return findHeading(/Spektakl w teatrze lalek/);
};

describe('payment modal (Figma 05)', () => {
  it('rejects a partial amount larger than what is left', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await theatrePath(user);
    await user.click(screen.getByRole('button', { name: /Dopłać 25,00.*za Zofia/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Wpłata na zbiórkę' });
    await user.click(within(dialog).getByRole('tab', { name: 'Część kwoty' }));
    await user.type(within(dialog).getByLabelText('Kwota częściowa'), '30');
    await user.click(within(dialog).getByRole('button', { name: /^Zapłać/ }));
    expect(await within(dialog).findByText('Kwota nie może być większa niż pozostało do zapłaty')).toBeInTheDocument();
  });

  it('pays the rest for own child: wallet first, then bank; board updates', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await theatrePath(user);
    await user.click(screen.getByRole('button', { name: /Dopłać 25,00.*za Zofia/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Wpłata na zbiórkę' });
    // 15 zł from the wallet + 10 zł from the bank (like in Figma)
    expect(within(dialog).getByText('Z Portfela').nextSibling).toHaveTextContent(money('15,00'));
    expect(within(dialog).getByText('Z rachunku bankowego').nextSibling).toHaveTextContent(money('10,00'));
    await user.click(within(dialog).getByRole('button', { name: /Zapłać 25,00/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('18 z 24 dzieci opłaconych')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toBeDefined();
  });

  it('can pay for another child of the class', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await theatrePath(user);
    await user.click(screen.getByRole('button', { name: 'GH' }));
    await user.click(await screen.findByRole('button', { name: 'Zapłać za to dziecko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Wpłata na zbiórkę' });
    expect(within(dialog).getByLabelText('Wybierz dziecko')).toHaveDisplayValue(/Gabriel Hajduk/);
    await user.click(within(dialog).getByRole('button', { name: /Zapłać 45,00/ }));
    expect(await screen.findByText('18 z 24 dzieci opłaconych')).toBeInTheDocument();
  });
});

describe('fundraiser form (Figma 04)', () => {
  it('shows validation errors from the shared schema', async () => {
    const { user } = renderApp('/fundraisers/new', { as: 'marta' });
    expect(await findHeading('Nowa zbiórka')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Opublikuj zbiórkę' }));
    expect(await screen.findByText('Nazwa musi mieć co najmniej 3 znaki')).toBeInTheDocument();
    expect(screen.getByText('Opisz cel zbiórki')).toBeInTheDocument();
    expect(screen.getByText('Podaj kwotę')).toBeInTheDocument();
  });

  it('rejects end date before start date and invalid amount', async () => {
    const { user } = renderApp('/fundraisers/new', { as: 'marta' });
    await findHeading('Nowa zbiórka');
    fireEvent.change(screen.getByLabelText('Data rozpoczęcia'), { target: { value: '2027-02-01' } });
    fireEvent.change(screen.getByLabelText('Data zakończenia'), { target: { value: '2027-01-01' } });
    await user.type(screen.getByLabelText('Kwota od dziecka'), '12,345');
    await user.click(screen.getByRole('button', { name: 'Opublikuj zbiórkę' }));
    expect(await screen.findByText('Data zakończenia nie może być wcześniejsza niż data rozpoczęcia')).toBeInTheDocument();
    expect(screen.getByText('Nieprawidłowa kwota, np. 35,00')).toBeInTheDocument();
  });

  it('publishes a fundraiser, shows the live total and opens its page', async () => {
    const { user } = renderApp('/fundraisers/new', { as: 'marta' });
    await findHeading('Nowa zbiórka');
    await user.type(screen.getByLabelText('Nazwa zbiórki'), 'Bal karnawałowy klasy 3B');
    await user.type(screen.getByLabelText('Cel zbiórki'), 'Wynajem sali i dekoracje');
    fireEvent.change(screen.getByLabelText('Data zakończenia'), { target: { value: '2027-01-31' } });
    await user.type(screen.getByLabelText('Kwota od dziecka'), '35');
    expect(await screen.findByText(money('840,00'))).toBeInTheDocument(); // 24 × 35 zł
    await user.click(screen.getByRole('button', { name: 'Opublikuj zbiórkę' }));
    expect(await findHeading(/Bal karnawałowy klasy 3B/)).toBeInTheDocument();
    expect(screen.getByText('0 z 24 dzieci opłaconych')).toBeInTheDocument();
  });

  it('non-treasurer cannot create a fundraiser', async () => {
    renderApp('/fundraisers/new', { as: 'ewa' });
    expect(await screen.findByText('Zbiórkę może utworzyć tylko Skarbnik')).toBeInTheDocument();
  });
});

describe('fundraiser logo', () => {
  it('is shown on the dashboard card and on the fundraiser page', async () => {
    const theatre = db.fundraisers.find((f) => f.title === 'Spektakl w teatrze lalek')!;
    theatre.logoUrl = '/uploads/logo-test.png';
    const { user, container } = renderApp('/', { as: 'marta' });
    await findHeading(/Dzień dobry/);
    expect(container.querySelector('img[src="/uploads/logo-test.png"]')).toBeInTheDocument();
    await theatrePath(user);
    expect(container.querySelector('h1 img[src="/uploads/logo-test.png"]')).toBeInTheDocument();
  });
});

describe('treasurer actions', () => {
  it('withdraw cannot exceed the fundraiser balance (server rule shown on the field)', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await theatrePath(user);
    await user.click(screen.getByRole('button', { name: 'Wypłać' }));
    const dialog = await screen.findByRole('dialog', { name: 'Wypłata ze zbiórki' });
    await user.type(within(dialog).getByLabelText('Kwota'), '9999');
    await user.type(within(dialog).getByLabelText('Tytuł wypłaty'), 'Bilety');
    await user.click(within(dialog).getByRole('button', { name: 'Wypłać' }));
    // server error (422 INSUFFICIENT_FUNDS) mapped onto the amount field
    expect(await within(dialog).findByText(/^Saldo zbiórki: 505,00\szł$/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closing a fundraiser refunds the balance and marks it closed', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await theatrePath(user);
    await user.click(screen.getByRole('button', { name: 'Zamknij zbiórkę i zwróć środki' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zamknąć zbiórkę?' });
    await user.click(within(dialog).getByRole('button', { name: 'Zamknij zbiórkę' }));
    expect(await screen.findByText('Zamknięta')).toBeInTheDocument();
    expect(screen.getAllByText(money('0,00')).length).toBeGreaterThan(0);
  });
});
