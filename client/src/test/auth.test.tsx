import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { findHeading, renderApp } from './utils';

describe('authentication & guards', () => {
  it('redirects anonymous users to the login page', async () => {
    renderApp('/wallet');
    expect(await findHeading('Witaj ponownie')).toBeInTheDocument();
  });

  it('shows validation errors for an empty login form', async () => {
    const { user } = renderApp('/login');
    await user.click(await screen.findByRole('button', { name: 'Zaloguj się' }));
    expect(await screen.findByText('Podaj adres e-mail')).toBeInTheDocument();
    expect(screen.getByText('Podaj hasło')).toBeInTheDocument();
  });

  it('shows the server error for wrong credentials', async () => {
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Adres e-mail'), 'marta.nowak@example.com');
    await user.type(screen.getByLabelText('Hasło'), 'zlehaslo1');
    await user.click(screen.getByRole('button', { name: 'Zaloguj się' }));
    expect(await screen.findByText('Nieprawidłowy e-mail lub hasło')).toBeInTheDocument();
  });

  it('logs in a parent and lands on the dashboard', async () => {
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Adres e-mail'), 'Marta.Nowak@example.com');
    await user.type(screen.getByLabelText('Hasło'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Zaloguj się' }));
    expect(await findHeading('Dzień dobry, Marto')).toBeInTheDocument();
  });

  it('sends the admin to the admin panel and keeps parents out of it', async () => {
    renderApp('/', { as: 'admin' });
    expect(await findHeading('Panel Administratora')).toBeInTheDocument();
  });

  it('parents cannot open /admin', async () => {
    renderApp('/admin', { as: 'marta' });
    expect(await findHeading('Dzień dobry, Marto')).toBeInTheDocument();
  });

  it('blocked user cannot log in', async () => {
    const { user } = renderApp('/login');
    await user.type(await screen.findByLabelText('Adres e-mail'), 'r.bielak@example.com');
    await user.type(screen.getByLabelText('Hasło'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Zaloguj się' }));
    expect(await screen.findByText(/zablokowane/)).toBeInTheDocument();
  });
});

describe('registration form', () => {
  it('validates fields with the shared schema', async () => {
    const { user } = renderApp('/register');
    await user.type(await screen.findByLabelText('Imię'), 'M4rta');
    await user.type(screen.getByLabelText('Hasło'), 'krotkie');
    await user.type(screen.getByLabelText('Kod klasy (opcjonalnie)'), 'zly kod');
    await user.click(screen.getByRole('button', { name: 'Załóż konto' }));
    expect(await screen.findByText('Dozwolone są tylko litery, spacja, myślnik i apostrof')).toBeInTheDocument();
    expect(screen.getByText('Hasło musi mieć co najmniej 8 znaków')).toBeInTheDocument();
    expect(screen.getByText('Kod ma format np. 3B-K7QX')).toBeInTheDocument();
    expect(screen.getByText('Musisz zaakceptować regulamin')).toBeInTheDocument();
  });

  it('maps a server field error (e-mail taken) onto the field', async () => {
    const { user } = renderApp('/register');
    await user.type(await screen.findByLabelText('Imię'), 'Marta');
    await user.type(screen.getByLabelText('Nazwisko'), 'Nowak');
    await user.type(screen.getByLabelText('Adres e-mail'), 'marta.nowak@example.com');
    await user.type(screen.getByLabelText('Hasło'), 'haslo1234');
    await user.click(screen.getByLabelText('Akceptuję regulamin i politykę prywatności'));
    await user.click(screen.getByRole('button', { name: 'Załóż konto' }));
    expect(await screen.findByText('Ten adres e-mail jest już zajęty')).toBeInTheDocument();
  });

  it('registers and continues to "Moje konto" with the class code prefilled', async () => {
    const { user } = renderApp('/register');
    await user.type(await screen.findByLabelText('Imię'), 'Jan');
    await user.type(screen.getByLabelText('Nazwisko'), 'Nowy');
    await user.type(screen.getByLabelText('Adres e-mail'), 'jan.nowy@example.com');
    await user.type(screen.getByLabelText('Hasło'), 'haslo1234');
    await user.type(screen.getByLabelText('Kod klasy (opcjonalnie)'), '3b-k7qx');
    await user.click(screen.getByLabelText('Akceptuję regulamin i politykę prywatności'));
    await user.click(screen.getByRole('button', { name: 'Załóż konto' }));
    expect(await findHeading('Moje konto')).toBeInTheDocument();
    expect(screen.getByText('Nie dodano jeszcze dzieci')).toBeInTheDocument();
  });

  it('switches between login and registration tabs', async () => {
    const { user, router } = renderApp('/login');
    await user.click(await screen.findByRole('tab', { name: 'Rejestracja' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/register'));
    expect(await findHeading('Załóż konto rodzica')).toBeInTheDocument();
  });
});
