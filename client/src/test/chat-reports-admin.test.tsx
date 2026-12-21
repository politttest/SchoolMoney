import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { findHeading, renderApp } from './utils';

describe('Czat (Figma 10)', () => {
  it('opens the class conversation and sends a message', async () => {
    const { user } = renderApp('/chat', { as: 'marta' });
    expect(await findHeading('Czat')).toBeInTheDocument();
    expect(await screen.findByText('Super. Resztę za Marysię dopłacę w piątek.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Treść wiadomości'), 'Dziękuję wszystkim!');
    await user.click(screen.getByRole('button', { name: 'Wyślij' }));
    expect(await screen.findByText('Dziękuję wszystkim!')).toBeInTheDocument();
    expect(screen.getByLabelText('Treść wiadomości')).toHaveValue('');
  });

  it('starts a new direct conversation', async () => {
    const { user, router } = renderApp('/chat', { as: 'marta' });
    await findHeading('Czat');
    await user.click(screen.getByRole('button', { name: 'Nowa rozmowa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nowa rozmowa' });
    await user.click(await within(dialog).findByRole('button', { name: /Paweł Wójcik/ }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/chat\/conv-/));
    expect(await screen.findByText('Napisz pierwszą wiadomość')).toBeInTheDocument();
  });
});

describe('Raporty (Figma 09)', () => {
  it('shows the fundraiser report with Figma totals and validates the date range', async () => {
    renderApp('/reports?type=fundraiser', { as: 'marta' });
    expect(await findHeading('Raporty finansowe')).toBeInTheDocument();
    expect(await screen.findByText(/Raport zbiórki:/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Od'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Do'), { target: { value: '2026-12-01' } });
    expect(await screen.findByText('Data „Do” musi być późniejsza niż „Od”')).toBeInTheDocument();
  });

  it('class report follows the class selector', async () => {
    const { user } = renderApp('/reports?type=class', { as: 'marta' });
    expect(await screen.findByText('Raport klasy 3B')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Wybór klasy' }));
    await user.click(screen.getByRole('menuitem', { name: /^Klasa 1A/ }));
    expect(await screen.findByText('Raport klasy 1A')).toBeInTheDocument();
  });

  it('child report defaults to my child from the selected class', async () => {
    const { user } = renderApp('/reports?type=child', { as: 'marta' });
    expect(await screen.findByText('Raport dziecka: Zofia Nowak')).toBeInTheDocument(); // 3B
    await user.click(screen.getByRole('button', { name: 'Wybór klasy' }));
    await user.click(screen.getByRole('menuitem', { name: /^Klasa 1A/ }));
    expect(await screen.findByText('Raport dziecka: Jakub Nowak')).toBeInTheDocument(); // 1A
  });

  it('PDF: paper version is rendered only while printing, as a plain table', async () => {
    renderApp('/reports?type=fundraiser', { as: 'marta' });
    await screen.findByText(/Raport zbiórki:/);
    expect(document.querySelector('.print-doc')).toBeNull();
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    const doc = document.querySelector('.print-doc') as HTMLElement;
    expect(doc).not.toBeNull();
    expect(doc.parentElement).toBe(document.body); // outside #root, so print CSS can hide the app
    expect(within(doc).getByRole('heading', { level: 1 })).toHaveTextContent(/Raport zbiórki:/);
    expect(
      within(doc)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Data', 'Operacja', 'Osoba', 'Kwota']);
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(document.querySelector('.print-doc')).toBeNull();
  });

  it('class report balance subtracts refunds of closed fundraisers', async () => {
    renderApp('/reports?type=class', { as: 'marta' });
    expect(await screen.findByText('Raport klasy 3B')).toBeInTheDocument();
    // 3B: paid 5 845 zł; paid out 660 zł (treasurer) + 360 zł (refunds, Kino) → 4 825 zł on accounts
    const tile = (label: string) => screen.getByText(label, { selector: 'p' }).nextElementSibling;
    expect(tile('Wpłacono')).toHaveTextContent(/5\s845,00\szł/);
    expect(tile('Wypłacono')).toHaveTextContent(/1\s020,00\szł/);
    expect(tile('Saldo')).toHaveTextContent(/4\s825,00\szł/);
  });

  it('switches to the class report', async () => {
    const { user } = renderApp('/reports', { as: 'marta' });
    await findHeading('Raporty finansowe');
    await user.click(screen.getByRole('radio', { name: /Klasa/ }));
    expect(await screen.findByText(/Raport klasy/)).toBeInTheDocument();
  });
});

describe('Panel Administratora (Figma 11)', () => {
  it('blocks and unblocks a user', async () => {
    const { user } = renderApp('/admin', { as: 'admin' });
    expect(await findHeading('Panel Administratora')).toBeInTheDocument();
    const row = (await screen.findByText('ewa.k@example.com')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Zablokuj' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zablokować?' });
    await user.type(within(dialog).getByLabelText('Powód (opcjonalnie)'), 'Test');
    await user.click(within(dialog).getByRole('button', { name: 'Zablokuj' }));
    await waitFor(() => expect(within(screen.getByText('ewa.k@example.com').closest('tr')!).getByText('Zablokowany')).toBeInTheDocument());
    await user.click(within(screen.getByText('ewa.k@example.com').closest('tr')!).getByRole('button', { name: 'Odblokuj' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Odblokuj' }));
    await waitFor(() => expect(within(screen.getByText('ewa.k@example.com').closest('tr')!).getByText('Aktywny')).toBeInTheDocument());
  });

  it('filters treasurers and lists fundraisers', async () => {
    const { user } = renderApp('/admin/treasurers', { as: 'admin' });
    expect(await screen.findByText('marta.nowak@example.com')).toBeInTheDocument();
    expect(screen.queryByText('ewa.k@example.com')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Zbiórki' }));
    expect(await screen.findByText('Kiermasz')).toBeInTheDocument();
  });

  it('admin contact with treasurers reuses the chat', async () => {
    renderApp('/admin/contact', { as: 'admin' });
    expect(await findHeading('Kontakt ze Skarbnikami')).toBeInTheDocument();
    expect((await screen.findAllByText('Robert Bielak')).length).toBeGreaterThan(0);
  });
});
