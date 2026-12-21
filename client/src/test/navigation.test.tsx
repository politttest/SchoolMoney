import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { findHeading, money, renderApp } from './utils';

describe('navigation between screens (top bar)', () => {
  it('visits every parent screen through the navigation', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    expect(await findHeading('Dzień dobry, Marto')).toBeInTheDocument();
    const nav = screen.getAllByRole('navigation', { name: 'Główna nawigacja' })[0];

    await user.click(within(nav).getByRole('link', { name: 'Zbiórki' }));
    expect(await findHeading('Zbiórki')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Klasa' }));
    expect(await findHeading('Klasa 3B')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Raporty' }));
    expect(await findHeading('Raporty finansowe')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Czat' }));
    expect(await findHeading('Czat')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Portfel' }));
    expect(await findHeading('Portfel')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Menu użytkownika' }));
    await user.click(screen.getByRole('menuitem', { name: 'Moje konto' }));
    expect(await findHeading('Moje konto')).toBeInTheDocument();
  });

  it('dashboard shows data from the Figma mockup', async () => {
    renderApp('/', { as: 'marta' });
    expect(await screen.findByText(/Masz 2 zbiórki do opłacenia/)).toBeInTheDocument();
    expect(screen.getAllByText(money('55,00')).length).toBeGreaterThan(0);
    expect(screen.getByText('Spektakl w teatrze lalek')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dopłać 25,00/ })).toBeInTheDocument();
  });

  it('opens a fundraiser from the dashboard card', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await user.click(await screen.findByRole('link', { name: 'Spektakl w teatrze lalek' }));
    expect(await findHeading(/Spektakl w teatrze lalek/)).toBeInTheDocument();
    expect(screen.getByText('17 z 24 dzieci opłaconych')).toBeInTheDocument();
    expect(screen.getAllByText(money('505,00')).length).toBeGreaterThan(0);
  });

  it('logout returns to the login page', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await user.click(await screen.findByRole('button', { name: 'Menu użytkownika' }));
    await user.click(screen.getByRole('menuitem', { name: 'Wyloguj' }));
    expect(await findHeading('Witaj ponownie')).toBeInTheDocument();
  });

  it('unknown address shows the 404 page', async () => {
    renderApp('/nie-ma-takiej', { as: 'marta' });
    expect(await findHeading('Nie ma takiej strony')).toBeInTheDocument();
  });

  it('theme toggle switches to dark mode', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await user.click(await screen.findByRole('button', { name: 'Włącz ciemny motyw' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
