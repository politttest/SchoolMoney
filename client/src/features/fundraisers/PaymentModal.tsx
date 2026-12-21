import { useMemo, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Plus, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ibanLast4, makePaymentFormSchema, type PaymentFormValues, type PaymentInput } from '@schoolmoney/shared';
import { endpoints } from '../../api/endpoints';
import { useFundraiser, useMoneyMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { KeyValueRow } from '../../components/ui/Card';
import { ChildTile } from '../../components/ui/Tiles';
import { Spinner } from '../../components/ui/feedback';
import { Field, FormError, Input, Segmented, Select } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { cn } from '../../lib/cn';
import { formatPLN, initials } from '../../lib/format';
import { applyApiError } from '../../lib/forms';

type Props = { fundraiserId: string; open: boolean; onClose: () => void; initialChildId?: string };

/** Figma 05 "Wpłata na zbiórkę": own child or any other child of the class, full or partial amount. */
export function PaymentModal({ fundraiserId, open, onClose, initialChildId }: Props) {
  const { data: f, isLoading } = useFundraiser(open ? fundraiserId : undefined);
  return (
    <Modal open={open} onClose={onClose} title="Wpłata na zbiórkę" subtitle={f ? `${f.title} · ${formatPLN(f.amountPerChild)} od dziecka` : undefined}>
      {isLoading || !f ? <Spinner /> : <PaymentForm key={f.id} fundraiser={f} initialChildId={initialChildId} onDone={onClose} />}
    </Modal>
  );
}

function PaymentForm({
  fundraiser: f,
  initialChildId,
  onDone,
}: {
  fundraiser: NonNullable<ReturnType<typeof useFundraiser>['data']>;
  initialChildId?: string;
  onDone: () => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const unpaid = f.participants.filter((p) => p.status !== 'PAID');
  const mine = unpaid.filter((p) => p.isMine);
  const others = unpaid.filter((p) => !p.isMine);
  const defaultChild = unpaid.find((p) => p.childId === initialChildId) ?? mine[0] ?? null;
  const [otherMode, setOtherMode] = useState(defaultChild ? !defaultChild.isMine : others.length > 0);

  const [childId, setChildId] = useState<string>(defaultChild?.childId ?? others[0]?.childId ?? '');
  const child = f.participants.find((p) => p.childId === childId);
  const remaining = child ? Math.max(0, f.amountPerChild - child.paid) : 0;
  // the allowed amount depends on the chosen child -> resolver always reads the latest schema
  const schemaRef = useRef(makePaymentFormSchema(remaining, f.allowPartialPayments));
  schemaRef.current = makePaymentFormSchema(remaining, f.allowPartialPayments);
  const resolver = useMemo<Resolver<PaymentFormValues, unknown, PaymentInput>>(
    () => (values, ctx, options) => zodResolver(schemaRef.current)(values, ctx, options) as ReturnType<Resolver<PaymentFormValues, unknown, PaymentInput>>,
    [],
  );

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<PaymentFormValues, unknown, PaymentInput>({
    resolver,
    defaultValues: { childId, mode: 'full', partialAmount: '' },
  });
  const selectChild = (id: string, other: boolean) => {
    setOtherMode(other);
    setChildId(id);
    setValue('childId', id);
    clearErrors();
  };
  const mode = watch('mode');
  const partialText = watch('partialAmount') ?? '';
  const mutation = useMoneyMutation((input: PaymentInput) => endpoints.pay(f.id, input));

  const wallet = user?.wallet.balance ?? 0;
  const parsedPartial = Math.round(Number(partialText.replace(',', '.').replace(/[^\d.]/g, '')) * 100) || 0;
  const toPay = mode === 'full' ? remaining : Math.min(parsedPartial, remaining);
  const fromWallet = Math.min(wallet, toPay);
  const fromBank = toPay - fromWallet;

  if (!unpaid.length) return <p className="py-6 text-center text-sm text-muted">Wszystkie dzieci mają już opłaconą tę zbiórkę.</p>;

  const onSubmit = handleSubmit(async (input) => {
    setFormError(null);
    try {
      await mutation.mutateAsync(input);
      toast.success(`Wpłacono ${formatPLN(input.amount)} za ${child?.firstName ?? 'dziecko'}`);
      onDone();
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-semibold">Za kogo płacisz?</legend>
        {mine.map((p) => (
          <button
            key={p.childId}
            type="button"
            aria-pressed={!otherMode && childId === p.childId}
            onClick={() => selectChild(p.childId, false)}
            className={cn(
              'flex items-center gap-3 rounded-[12px] border px-3 py-3 text-left transition',
              !otherMode && childId === p.childId ? 'border-accent bg-raised' : 'border-line hover:bg-raised',
            )}
          >
            <span className="w-10">
              <ChildTile label={initials(p.firstName, p.lastName)} status={p.status} fill={p.paid / f.amountPerChild} size="md" />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-semibold">
                {p.firstName} {p.lastName}
              </span>
              <span className="block text-[13px] text-muted">Twoje dziecko · pozostało {formatPLN(f.amountPerChild - p.paid)}</span>
            </span>
            {!otherMode && childId === p.childId && <Check className="size-5 text-fg-accent" />}
          </button>
        ))}
        {others.length > 0 && (
          <div className={cn('rounded-[12px] border px-3 py-3 transition', otherMode ? 'border-accent bg-raised' : 'border-line')}>
            <button
              type="button"
              aria-pressed={otherMode}
              onClick={() => selectChild(others[0].childId, true)}
              className="flex w-full items-center gap-3 text-left"
            >
              <span className="flex size-10 items-center justify-center rounded-[8px] border-[1.5px] border-dashed border-line text-muted">
                <Plus className="size-4" />
              </span>
              <span className="flex-1">
                <span className="block text-sm font-semibold">Inne dziecko z klasy</span>
                <span className="block text-[13px] text-muted">Możesz zapłacić za czyjeś dziecko</span>
              </span>
            </button>
            {otherMode && (
              <Field label="Wybierz dziecko" className="mt-3" error={errors.childId?.message}>
                {(p) => (
                  <Select {...p} value={childId} onChange={(e) => selectChild(e.target.value, true)}>
                    {others.map((o) => (
                      <option key={o.childId} value={o.childId}>
                        {o.firstName} {o.lastName} — pozostało {formatPLN(f.amountPerChild - o.paid)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold">Kwota</p>
        <Segmented
          label="Kwota"
          value={mode}
          onChange={(m) => (setValue('mode', m), clearErrors())}
          options={[
            { value: 'full', label: `Całość: ${formatPLN(remaining)}` },
            { value: 'partial', label: 'Część kwoty' },
          ]}
        />
        {errors.mode?.message && (
          <p role="alert" className="text-[12px] font-medium text-danger">
            {errors.mode.message}
          </p>
        )}
        {mode === 'partial' && (
          <Field label="Kwota częściowa" error={errors.partialAmount?.message} hint={`Maksymalnie ${formatPLN(remaining)}`}>
            {(p) => <Input {...p} inputMode="decimal" placeholder="np. 20,00" {...register('partialAmount')} />}
          </Field>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold">Zapłać z</p>
        <div className="flex items-center gap-3 rounded-[12px] border border-line px-3 py-3">
          <span className="flex size-9 items-center justify-center rounded-[8px] bg-raised">
            <Wallet className="size-4" />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-semibold">
              {user?.externalIban ? `Rachunek bankowy •••• ${ibanLast4(user.externalIban)}` : 'Brak rachunku bankowego'}
            </span>
            <span className="block text-[13px] text-muted">
              {wallet > 0 ? `Najpierw użyjemy ${formatPLN(Math.min(wallet, toPay))} z Portfela` : 'Portfel jest pusty'}
            </span>
          </span>
          <Link to="/account" className="text-sm font-semibold text-fg-accent">
            Zmień
          </Link>
        </div>
        <div>
          <KeyValueRow label="Z Portfela" value={formatPLN(fromWallet)} />
          <KeyValueRow label="Z rachunku bankowego" value={formatPLN(fromBank)} />
        </div>
      </div>

      <Button type="submit" loading={isSubmitting} icon={<Check className="size-4" />} className="w-full">
        Zapłać {formatPLN(toPay)}
      </Button>
    </form>
  );
}
