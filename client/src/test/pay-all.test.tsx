import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { db } from '../mocks/db';
import { findHeading, money, renderApp } from './utils';

describe('"Zapłać wszystko" on the dashboard', () => {
  it('asks for confirmation and shows the wallet / bank split before paying', async () => {
    const { user } = renderApp('/', { as: 'marta' });
    await findHeading('Dzień dobry, Marto');
    await user.click(screen.getByRole('button', { name: 'Zapłać wszystko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zapłacić wszystko?' });
    // 55 zł due, 15 zł in the wallet → 40 zł from the bank account
    expect(within(dialog).getByText('Z Portfela').closest('div')).toHaveTextContent(money('15,00'));
    expect(
      within(dialog)
        .getByText(/Z rachunku bankowego •••• 4821/)
        .closest('div'),
    ).toHaveTextContent(money('40,00'));
    expect(within(dialog).getByText(/zostanie pobrane z Twojego rachunku bankowego/)).toBeInTheDocument();

    // cancel → nothing paid
    await user.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
    expect(screen.getByText(/Masz 2 zbiórki do opłacenia/)).toBeInTheDocument();

    // confirm → paid, toast tells where the money came from
    await user.click(screen.getByRole('button', { name: 'Zapłać wszystko' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Zapłać 55,00/ }));
    expect(await screen.findByText(/Opłacono 55,00\szł \(15,00\szł z Portfela, 40,00\szł z rachunku bankowego\)/)).toBeInTheDocument();
    expect(await screen.findByText('Wszystkie zbiórki są opłacone. Dziękujemy!')).toBeInTheDocument();
  });

  it('without a bank account and not enough in the wallet the payment is blocked', async () => {
    db.users.find((u) => u.id === 'u-marta')!.externalIban = null;
    const { user } = renderApp('/', { as: 'marta' });
    await findHeading('Dzień dobry, Marto');
    await user.click(screen.getByRole('button', { name: 'Zapłać wszystko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zapłacić wszystko?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/nie masz podanego rachunku bankowego/);
    expect(within(dialog).getByRole('button', { name: /Zapłać 55,00/ })).toBeDisabled();
  });

  it('API: pay-all is all-or-nothing (no partial payments when funds are missing)', async () => {
    db.users.find((u) => u.id === 'u-marta')!.externalIban = null;
    const before = db.transactions.length;
    const res = await fetch(new URL('/api/payments/pay-all', window.location.origin), {
      method: 'POST',
      headers: { Authorization: 'Bearer mock-token-u-marta' },
    });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('NO_BANK_ACCOUNT');
    await waitFor(() => expect(db.transactions.length).toBe(before));
  });
});

describe('demo data: Anna Hajduk has no bank account', () => {
  it('cannot pay 45 zł with an empty wallet and is sent to "Moje konto"', async () => {
    const { user } = renderApp('/', { as: 'anna' });
    expect(await findHeading('Dzień dobry, Anno')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zapłać wszystko' }));
    const dialog = await screen.findByRole('dialog', { name: 'Zapłacić wszystko?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/W Portfelu brakuje 45,00\szł/);
    expect(within(dialog).getByRole('link', { name: 'Dodaj rachunek w „Moje konto”' })).toHaveAttribute('href', '/account');
  });
});
