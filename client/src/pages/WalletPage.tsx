import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { ArrowDownLeft, ArrowUpRight, Copy, Pencil } from 'lucide-react';
import {
  formatIban,
  ibanLast4,
  payoutFormSchema,
  topUpFormSchema,
  type PayoutFormValues,
  type PayoutInput,
  type TopUpFormValues,
  type TopUpInput,
} from '@schoolmoney/shared';
import { endpoints } from '../api/endpoints';
import { useMoneyMutation, useWallet, useWalletTransactions } from '../api/hooks';
import { ButtonLink, Button } from '../components/ui/Button';
import { AccentCard, Card, PageHeader } from '../components/ui/Card';
import { Badge, ErrorState, Spinner } from '../components/ui/feedback';
import { Field, FormError, Input } from '../components/ui/form';
import { Table, Td, Th } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { cn } from '../lib/cn';
import { formatDateShort, formatPLN } from '../lib/format';
import { applyApiError, zodForm } from '../lib/forms';

function TopUpCard() {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TopUpFormValues, unknown, TopUpInput>({ resolver: zodForm(topUpFormSchema), defaultValues: { amount: '' } });
  const mutation = useMoneyMutation(endpoints.topUp);
  return (
    <Card>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await mutation.mutateAsync(v);
            toast.success(`Doładowano Portfel o ${formatPLN(v.amount)}`);
            reset({ amount: '' });
          } catch (e) {
            setFormError(applyApiError(e, setError));
          }
        })}
      >
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <ArrowDownLeft className="size-5 text-success" /> Doładuj Portfel
        </h2>
        <p className="text-[13px] text-muted">Opcjonalnie. Zbiórki opłacisz też bez doładowania.</p>
        <FormError message={formError} />
        <Field label="Kwota" error={errors.amount?.message}>
          {(p) => <Input {...p} inputMode="decimal" placeholder="20,00 zł" {...register('amount')} />}
        </Field>
        <Button type="submit" variant="outline" loading={isSubmitting} className="w-full">
          Doładuj
        </Button>
      </form>
    </Card>
  );
}

function PayoutCard({ defaultIban }: { defaultIban: string | null }) {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PayoutFormValues, unknown, PayoutInput>({
    resolver: zodForm(payoutFormSchema),
    defaultValues: { iban: defaultIban ? formatIban(defaultIban) : '', amount: '' },
  });
  const mutation = useMoneyMutation(endpoints.payout);
  return (
    <Card>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await mutation.mutateAsync(v);
            toast.success(`Wysłano przelew ${formatPLN(v.amount)}`);
            reset({ iban: formatIban(v.iban), amount: '' });
          } catch (e) {
            setFormError(applyApiError(e, setError));
          }
        })}
      >
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <ArrowUpRight className="size-5 text-fg-accent" /> Przelew zewnętrzny
        </h2>
        <p className="text-[13px] text-muted">Jedyny sposób, by pieniądze opuściły system.</p>
        <FormError message={formError} />
        <Field label="Na rachunek" error={errors.iban?.message}>
          {(p) => <Input {...p} placeholder="PL00 0000 0000 0000 0000 0000 0000" {...register('iban')} />}
        </Field>
        <Field label="Kwota" error={errors.amount?.message}>
          {(p) => <Input {...p} inputMode="decimal" placeholder="0,00 zł" {...register('amount')} />}
        </Field>
        <Button type="submit" variant="outline" loading={isSubmitting} className="w-full">
          Wypłać
        </Button>
      </form>
    </Card>
  );
}

/** Figma 08 "Portfel": internal wallet, top-up from bank, external payout, history. */
export function WalletPage() {
  const toast = useToast();
  const wallet = useWallet();
  const history = useWalletTransactions();

  if (wallet.isLoading) return <Spinner />;
  if (wallet.isError) return <ErrorState onRetry={wallet.refetch} />;
  const w = wallet.data!;

  return (
    <>
      <PageHeader
        title="Portfel"
        subtitle="Zwroty ze zbiórek i Twój rachunek bankowy"
        actions={
          <ButtonLink to="/account" variant="outline" icon={<Pencil className="size-4" />}>
            Zmień rachunek
          </ButtonLink>
        }
      />
      <div className="grid gap-4 md:grid-cols-[1fr_240px_240px]">
        <AccentCard className="flex flex-col gap-2">
          <p className="text-[15px] font-semibold">Środki w Portfelu</p>
          <p className="font-display text-[48px] leading-[54px] font-bold">{formatPLN(w.balance)}</p>
          <button
            type="button"
            aria-label="Kopiuj numer Portfela"
            className="flex w-fit items-center gap-2 font-mono text-sm font-medium"
            onClick={() =>
              navigator.clipboard?.writeText(w.accountNumber).then(
                () => toast.success('Skopiowano numer konta'),
                () => undefined,
              )
            }
          >
            {formatIban(w.accountNumber)} <Copy className="size-4" />
          </button>
        </AccentCard>
        <Card className="flex flex-col justify-center gap-1">
          <p className="text-[13px] font-semibold text-muted">Rachunek bankowy</p>
          <p className="font-display text-[26px] font-bold">{w.externalIban ? `•••• ${ibanLast4(w.externalIban)}` : 'Brak'}</p>
        </Card>
        <Card className="flex flex-col justify-center gap-1">
          <p className="text-[13px] font-semibold text-muted">Zwroty w tym miesiącu</p>
          <p className="font-display text-[26px] font-bold text-success">{formatPLN(w.refundsThisMonth, { sign: true })}</p>
        </Card>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[420px_1fr]">
        <div className="flex flex-col gap-4">
          <TopUpCard />
          <PayoutCard defaultIban={w.externalIban} />
        </div>
        <Card className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Historia operacji</h2>
            <Badge>Ostatnie</Badge>
          </div>
          {history.isLoading ? (
            <Spinner />
          ) : (
            <Table className="min-w-[440px]">
              <thead>
                <tr>
                  <Th>Opis</Th>
                  <Th>Data</Th>
                  <Th className="text-right">Kwota</Th>
                </tr>
              </thead>
              <tbody>
                {history.data!.map((t) => (
                  <tr key={t.id}>
                    <Td>
                      <span className="flex items-center gap-3">
                        <span
                          className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-[8px]',
                            t.amount > 0 ? 'bg-success-soft text-success' : 'bg-accent-soft text-fg-accent',
                          )}
                        >
                          {t.amount > 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                        </span>
                        <span>
                          <span className="block font-medium">{t.title}</span>
                          {t.subtitle && <span className="block text-xs text-muted">{t.subtitle}</span>}
                        </span>
                      </span>
                    </Td>
                    <Td className="text-muted">{formatDateShort(t.createdAt)}</Td>
                    <Td className={cn('text-right font-semibold', t.amount > 0 && 'text-success')}>{formatPLN(t.amount, { sign: true })}</Td>
                  </tr>
                ))}
                {history.data!.length === 0 && (
                  <tr>
                    <Td colSpan={3} className="py-6 text-center text-muted">
                      Brak operacji
                    </Td>
                  </tr>
                )}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
