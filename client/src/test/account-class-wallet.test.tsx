import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { db } from '../mocks/db';
import { findHeading, money, renderApp } from './utils';

describe('Moje konto (Figma 07)', () => {
  it('validates IBAN with checksum', async () => {
    const { user } = renderApp('/account', { as: 'marta' });
    await findHeading('Moje konto');
    const iban = screen.getByLabelText('Numer rachunku');
    await user.clear(iban);
    await user.type(iban, 'PL00 1234 5678');
    await user.click(screen.getByRole('button', { name: 'Zapisz rachunek' }));
    expect(await screen.findByText('Nieprawidłowy numer rachunku (IBAN)')).toBeInTheDocument();
  });

  it('adds a child and requests joining a class by code', async () => {
    const { user } = renderApp('/account', { as: 'ewa' });
    await findHeading('Moje konto');
    await user.click(screen.getByRole('button', { name: 'Dodaj dziecko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dodaj dziecko' });
    await user.type(within(dialog).getByLabelText('Imię dziecka'), 'Ola');
    await user.type(within(dialog).getByLabelText('Nazwisko dziecka'), 'Kaczmarek');
    fireEvent.change(within(dialog).getByLabelText('Data urodzenia'), { target: { value: '2020-05-05' } });
    await user.click(within(dialog).getByRole('button', { name: 'Dodaj dziecko' }));
    expect(await screen.findByText('Ola Kaczmarek')).toBeInTheDocument();

    const code = await screen.findByLabelText(/Kod od Skarbnika/);
    await user.type(code, 'XX-0000');
    await user.click(screen.getByRole('button', { name: 'Dołącz' }));
    expect(await screen.findByText('Kod jest nieprawidłowy lub wygasł')).toBeInTheDocument();

    await user.clear(code);
    await user.type(code, '1a-m2pd');
    await user.click(screen.getByRole('button', { name: 'Dołącz' }));
    expect(await screen.findByText('Czeka na Skarbnika')).toBeInTheDocument();
  });

  it('child birth date cannot be in the future', async () => {
    const { user } = renderApp('/account', { as: 'marta' });
    await findHeading('Moje konto');
    await user.click(screen.getByRole('button', { name: 'Dodaj dziecko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dodaj dziecko' });
    await user.type(within(dialog).getByLabelText('Imię dziecka'), 'Ala');
    await user.type(within(dialog).getByLabelText('Nazwisko dziecka'), 'Nowak');
    fireEvent.change(within(dialog).getByLabelText('Data urodzenia'), { target: { value: '2999-01-01' } });
    await user.click(within(dialog).getByRole('button', { name: 'Dodaj dziecko' }));
    expect(await within(dialog).findByText('Data urodzenia nie może być w przyszłości')).toBeInTheDocument();
  });
});

describe('Klasa (Figma 06)', () => {
  it('treasurer sees the access code and approves a pending child', async () => {
    const { user } = renderApp('/classes/c-3b', { as: 'marta' });
    expect(await findHeading('Klasa 3B')).toBeInTheDocument();
    expect(screen.getByTestId('class-code')).toHaveTextContent('3B-K7QX');
    expect(await screen.findByText('Lena Pawlak')).toBeInTheDocument();
    const row = screen.getByText('Lena Pawlak').closest('div')!.parentElement!;
    await user.click(within(row).getByRole('button', { name: 'Potwierdź' }));
    await waitFor(() => expect(screen.queryByText('Rodzic: Tomasz Pawlak', { exact: false })).not.toBeInTheDocument());
    expect(await screen.findByText('Dzieci w klasie (25)')).toBeInTheDocument();
  });

  it('search filters the children table', async () => {
    const { user } = renderApp('/classes/c-3b', { as: 'marta' });
    await screen.findByText('Dzieci w klasie (24)');
    await user.type(screen.getByLabelText('Szukaj dziecka lub rodzica'), 'tomczak');
    expect(screen.getByText('Maria Tomczak')).toBeInTheDocument();
    expect(screen.queryByText('Adam Kaczmarek')).not.toBeInTheDocument();
  });

  it('class page follows the class selector and vice versa', async () => {
    const { user, router } = renderApp('/classes/c-1a', { as: 'marta' });
    expect(await findHeading('Klasa 1A')).toBeInTheDocument();
    // opened by link → selector shows the same class
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wybór klasy' })).toHaveTextContent('Klasa 1A'));
    // switching in the selector → page changes too
    await user.click(screen.getByRole('button', { name: 'Wybór klasy' }));
    await user.click(screen.getByRole('menuitem', { name: /^Klasa 3B/ }));
    expect(await findHeading('Klasa 3B')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/classes/c-3b');
    expect(screen.getByRole('button', { name: 'Wybór klasy' })).toHaveTextContent('Klasa 3B');
  });

  it('fundraiser opened by link switches the selector to its class', async () => {
    localStorage.setItem('sm-class', 'c-3b');
    const gifts = db.fundraisers.find((f) => f.title === 'Prezenty na Mikołajki')!;
    renderApp(`/fundraisers/${gifts.id}`, { as: 'marta' });
    expect(await findHeading('Prezenty na Mikołajki')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wybór klasy' })).toHaveTextContent('Klasa 1A'));
  });

  it('regular parent does not see the code nor admin actions', async () => {
    renderApp('/classes/c-3b', { as: 'ewa' });
    await findHeading('Klasa 3B');
    expect(screen.queryByTestId('class-code')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Wypisz:/ })).not.toBeInTheDocument();
  });

  it('creates a new class from the class selector (creator becomes treasurer)', async () => {
    const { user } = renderApp('/', { as: 'ewa' });
    await findHeading(/Dzień dobry/);
    await user.click(screen.getByRole('button', { name: 'Wybór klasy' }));
    await user.click(screen.getByRole('menuitem', { name: 'Utwórz nową klasę' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa klasa' });
    await user.type(within(dialog).getByLabelText('Nazwa klasy'), '2a');
    await user.type(within(dialog).getByLabelText('Szkoła'), 'SP 7 w Łodzi');
    await user.click(within(dialog).getByRole('button', { name: 'Utwórz klasę' }));
    expect(await findHeading('Klasa 2A')).toBeInTheDocument();
    expect(screen.getByTestId('class-code')).toHaveTextContent(/^2A-[A-Z0-9]{4}$/);
  });
});

describe('Portfel (Figma 08)', () => {
  it('shows the wallet and rejects a payout above the balance', async () => {
    const { user } = renderApp('/wallet', { as: 'marta' });
    expect(await findHeading('Portfel')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Kwota', { selector: 'input[placeholder="0,00 zł"]' }), '100');
    await user.click(screen.getByRole('button', { name: 'Wypłać' }));
    expect(await screen.findByText(/Dostępne:/)).toBeInTheDocument();
  });

  it('top-up increases the balance', async () => {
    const { user } = renderApp('/wallet', { as: 'marta' });
    await findHeading('Portfel');
    await user.type(screen.getByLabelText('Kwota', { selector: 'input[placeholder="20,00 zł"]' }), '20');
    await user.click(screen.getByRole('button', { name: 'Doładuj' }));
    expect((await screen.findAllByText(money('35,00'))).length).toBeGreaterThan(0);
  });
});
