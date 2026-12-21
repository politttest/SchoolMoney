import { useState } from 'react';
import { useForm, type FieldValues } from 'react-hook-form';

import {
  depositFormSchema,
  invoiceFormSchema,
  LIMITS,
  withdrawFormSchema,
  type DepositFormValues,
  type DepositInput,
  type FundraiserDetail,
  type InvoiceFormValues,
  type InvoiceInput,
  type WithdrawFormValues,
  type WithdrawInput,
} from '@schoolmoney/shared';
import { endpoints } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { useMoneyMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { Field, FormError, Input } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { formatPLN, todayIso } from '../../lib/format';
import { applyApiError, zodForm } from '../../lib/forms';

type ModalProps = { fundraiser: FundraiserDetail; open: boolean; onClose: () => void };

function useSubmit<TOut, TValues extends FieldValues>(fn: (v: TOut) => Promise<unknown>, success: (v: TOut) => string, onClose: () => void) {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const mutation = useMoneyMutation(fn);
  const submit = (setError: Parameters<typeof applyApiError<TValues>>[1]) => async (values: TOut) => {
    setFormError(null);
    try {
      await mutation.mutateAsync(values);
      toast.success(success(values));
      onClose();
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  };
  return { formError, submit };
}

/** Treasurer withdraws money from the fundraiser account to own wallet (also during the fundraiser, e.g. advance payment). */
export function WithdrawModal({ fundraiser: f, open, onClose }: ModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="Wypłata ze zbiórki" subtitle={`Saldo zbiórki: ${formatPLN(f.balance)}. Środki trafią do Twojego Portfela.`}>
      <WithdrawForm fundraiser={f} onClose={onClose} />
    </Modal>
  );
}
function WithdrawForm({ fundraiser: f, onClose }: { fundraiser: FundraiserDetail; onClose: () => void }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<WithdrawFormValues, unknown, WithdrawInput>({ resolver: zodForm(withdrawFormSchema) });
  const { formError, submit } = useSubmit<WithdrawInput, WithdrawFormValues>(
    (v) => endpoints.withdraw(f.id, v),
    (v) => `Wypłacono ${formatPLN(v.amount)} do Portfela`,
    onClose,
  );
  return (
    <form onSubmit={handleSubmit(submit(setError))} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <Field label="Kwota" error={errors.amount?.message}>
        {(p) => <Input {...p} inputMode="decimal" placeholder="np. 300,00" {...register('amount')} />}
      </Field>
      <Field label="Tytuł wypłaty" error={errors.title?.message} hint="Widoczny dla wszystkich rodziców klasy">
        {(p) => <Input {...p} placeholder="np. Zaliczka za teatr" {...register('title')} />}
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Wypłać
      </Button>
    </form>
  );
}

/** Author returns money to a fundraiser they previously withdrew from. */
export function DepositModal({ fundraiser: f, open, onClose }: ModalProps) {
  const { user } = useAuth();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Wpłata na zbiórkę"
      subtitle={`Zwrot środków z Twojego Portfela (dostępne ${formatPLN(user?.wallet.balance ?? 0)}).`}
    >
      <DepositForm fundraiser={f} onClose={onClose} />
    </Modal>
  );
}
function DepositForm({ fundraiser: f, onClose }: { fundraiser: FundraiserDetail; onClose: () => void }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DepositFormValues, unknown, DepositInput>({ resolver: zodForm(depositFormSchema) });
  const { formError, submit } = useSubmit<DepositInput, DepositFormValues>(
    (v) => endpoints.deposit(f.id, v),
    (v) => `Wpłacono ${formatPLN(v.amount)} na zbiórkę`,
    onClose,
  );
  return (
    <form onSubmit={handleSubmit(submit(setError))} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <Field label="Kwota" error={errors.amount?.message}>
        {(p) => <Input {...p} inputMode="decimal" placeholder="np. 50,00" {...register('amount')} />}
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Wpłać na zbiórkę
      </Button>
    </form>
  );
}

/** Invoices / receipts visible to everyone in the class. File goes through POST /api/uploads first. */
export function InvoiceModal({ fundraiser: f, open, onClose }: ModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="Dodaj fakturę lub rachunek" subtitle="Dokument zobaczą wszyscy rodzice w klasie.">
      <InvoiceForm fundraiser={f} onClose={onClose} />
    </Modal>
  );
}
function InvoiceForm({ fundraiser: f, onClose }: { fundraiser: FundraiserDetail; onClose: () => void }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<InvoiceFormValues, unknown, InvoiceInput>({
    resolver: zodForm(invoiceFormSchema),
    defaultValues: { issueDate: todayIso(), fileUrl: '' },
  });
  const { formError, submit } = useSubmit<InvoiceInput, InvoiceFormValues>(
    (v) => endpoints.addInvoice(f.id, v),
    (v) => `Dodano dokument ${v.title}`,
    onClose,
  );

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > LIMITS.INVOICE_MAX_BYTES) {
      setError('fileUrl', { message: 'Plik może mieć maksymalnie 5 MB' });
      return;
    }
    setUploading(true);
    try {
      const { url } = await endpoints.upload(file);
      setValue('fileUrl', url, { shouldValidate: true });
      setFileName(file.name);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(submit(setError))} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <Field label="Tytuł dokumentu" error={errors.title?.message}>
        {(p) => <Input {...p} placeholder="np. FV 118/2026 zaliczka" {...register('title')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kwota" error={errors.amount?.message}>
          {(p) => <Input {...p} inputMode="decimal" placeholder="300,00" {...register('amount')} />}
        </Field>
        <Field label="Data wystawienia" error={errors.issueDate?.message}>
          {(p) => <Input {...p} type="date" {...register('issueDate')} />}
        </Field>
      </div>
      <Field label="Plik (PDF lub zdjęcie)" error={errors.fileUrl?.message} hint={fileName ? `Dołączono: ${fileName}` : 'Maksymalnie 5 MB'}>
        {(p) => <Input {...p} type="file" accept="application/pdf,image/*" onChange={(e) => onFile(e.target.files?.[0])} />}
      </Field>
      <Button type="submit" loading={isSubmitting || uploading} className="w-full">
        Dodaj dokument
      </Button>
    </form>
  );
}

/** Closing = automatic refunds of the remaining balance to payers. */
export function CloseFundraiserModal({ fundraiser: f, open, onClose }: ModalProps) {
  const toast = useToast();
  const mutation = useMoneyMutation(() => endpoints.closeFundraiser(f.id));
  return (
    <Modal open={open} onClose={onClose} title="Zamknąć zbiórkę?" subtitle="Tej operacji nie można cofnąć.">
      <p className="mb-5 text-sm text-muted">
        Pozostałe saldo <b className="text-fg">{formatPLN(f.balance)}</b> wróci automatycznie do Portfeli rodziców — proporcjonalnie do ich wpłat. Po zamknięciu
        nie będzie można wpłacać ani wypłacać środków.
      </p>
      <div className="flex justify-end gap-3">
        <Button variant="outline" onClick={onClose}>
          Anuluj
        </Button>
        <Button
          variant="danger"
          loading={mutation.isPending}
          onClick={async () => {
            try {
              await mutation.mutateAsync(undefined);
              toast.success('Zbiórka zamknięta, środki zwrócone rodzicom');
              onClose();
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          Zamknij zbiórkę
        </Button>
      </div>
    </Modal>
  );
}
