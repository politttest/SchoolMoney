import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useNavigate, useParams } from 'react-router-dom';
import { Check, Lock, Plus } from 'lucide-react';
import {
  fundraiserFormSchemaFor,
  warsawToday,
  LIMITS,
  parsePLN,
  toInputValue,
  type FundraiserDetail,
  type FundraiserFormValues,
  type UpdateFundraiserInput,
} from '@schoolmoney/shared';
import { errorMessage } from '../api/client';
import { endpoints } from '../api/endpoints';
import { useApiMutation, useClassChildren, useClassDetail, useFundraiser } from '../api/hooks';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { Button, ButtonLink } from '../components/ui/Button';
import { AccentCard, Card, PageHeader } from '../components/ui/Card';
import { EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { Field, FormError, Input, Textarea, Toggle } from '../components/ui/form';
import { ChildTile } from '../components/ui/Tiles';
import { useToast } from '../components/ui/Toast';
import { formatPLN, initials } from '../lib/format';
import { applyApiError, zodForm } from '../lib/forms';

/** Figma 04 "Nowa zbiórka" — also used for full edit by the author (/fundraisers/:id/edit). */
export function FundraiserFormPage() {
  const { id } = useParams();
  const { selected } = useSelectedClass();
  const existing = useFundraiser(id);

  if (id && existing.isLoading) return <Spinner />;
  if (id && existing.isError) return <ErrorState onRetry={existing.refetch} />;
  if (id && existing.data && !existing.data.canManage)
    return <EmptyState title="Tylko autor może edytować tę zbiórkę" action={<ButtonLink to={`/fundraisers/${id}`}>Wróć</ButtonLink>} />;

  const classId = existing.data?.classId ?? selected?.id;
  if (!id && (!selected || !selected.isTreasurer))
    return (
      <EmptyState
        title="Zbiórkę może utworzyć tylko Skarbnik"
        description="Wybierz klasę, w której jesteś Skarbnikiem, albo utwórz nową klasę w menu „Klasa”."
        action={<ButtonLink to="/">Wróć do pulpitu</ButtonLink>}
      />
    );

  return <FundraiserForm key={id ?? 'new'} classId={classId!} existing={existing.data} />;
}

function FundraiserForm({ classId, existing }: { classId: string; existing?: FundraiserDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const today = warsawToday();
  const [formError, setFormError] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(existing?.logoUrl ?? null);
  const { data: cls } = useClassDetail(classId);
  const { data: classChildren } = useClassChildren(classId);

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FundraiserFormValues, unknown, UpdateFundraiserInput>({
    resolver: zodForm(fundraiserFormSchemaFor(existing?.startDate)),
    defaultValues: existing
      ? {
          title: existing.title,
          goal: existing.goal,
          description: existing.description ?? '',
          logoUrl: existing.logoUrl ?? undefined,
          startDate: existing.startDate,
          endDate: existing.endDate,
          amountPerChild: toInputValue(existing.amountPerChild),
          allowPartialPayments: existing.allowPartialPayments,
        }
      : { title: '', goal: '', description: '', startDate: today, endDate: '', amountPerChild: '', allowPartialPayments: true },
  });

  const mutation = useApiMutation(
    (values: UpdateFundraiserInput) => (existing ? endpoints.updateFundraiser(existing.id, values) : endpoints.createFundraiser({ ...values, classId })),
    [['fundraisers'], ['dashboard'], ['classes']],
  );

  const childrenCount = existing ? existing.totalCount : (classChildren?.length ?? cls?.childrenCount ?? 0);
  const amount = parsePLN(watch('amountPerChild') ?? '') ?? 0;
  const previewTiles = existing
    ? existing.participants.map((p) => initials(p.firstName, p.lastName))
    : (classChildren ?? []).map((c) => initials(c.firstName, c.lastName));

  const onLogo = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > LIMITS.LOGO_MAX_BYTES) return toast.error('Logo może mieć maksymalnie 2 MB');
    if (!['image/png', 'image/svg+xml', 'image/jpeg'].includes(file.type)) return toast.error('Dozwolone formaty: PNG, SVG, JPG');
    try {
      const { url } = await endpoints.upload(file);
      setValue('logoUrl', url);
      setLogoPreview(url);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const f = await mutation.mutateAsync(values);
      toast.success(existing ? 'Zapisano zmiany w zbiórce' : 'Zbiórka opublikowana');
      navigate(`/fundraisers/${f.id}`);
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <PageHeader
        title={existing ? 'Edycja zbiórki' : 'Nowa zbiórka'}
        subtitle={`Zbiórka należy do klasy ${cls?.name ?? existing?.className ?? ''}. Jako Skarbnik możesz ją później w pełni edytować.`}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate(-1)}>
              Anuluj
            </Button>
            <Button type="submit" loading={isSubmitting} icon={<Check className="size-4" />}>
              {existing ? 'Zapisz zmiany' : 'Opublikuj zbiórkę'}
            </Button>
          </>
        }
      />
      <FormError message={formError} />

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_400px]">
        <Card className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-bold">Informacje</h2>

          <label className="flex w-fit cursor-pointer items-center gap-4">
            <span className="flex size-[72px] items-center justify-center overflow-hidden rounded-[10px] border-[1.5px] border-dashed border-accent bg-raised text-fg-accent">
              {logoPreview ? <img src={logoPreview} alt="Logo zbiórki" className="size-full object-cover" /> : <Plus className="size-6" />}
            </span>
            <span>
              <span className="block text-[15px] font-semibold">Logo zbiórki</span>
              <span className="block text-[13px] text-muted">PNG lub SVG, najwyżej 2 MB</span>
            </span>
            <input
              type="file"
              accept="image/png,image/svg+xml,image/jpeg"
              className="sr-only"
              aria-label="Logo zbiórki"
              onChange={(e) => onLogo(e.target.files?.[0])}
            />
          </label>

          <Field label="Nazwa zbiórki" error={errors.title?.message}>
            {(p) => <Input {...p} placeholder="np. Bal karnawałowy klasy 3B" {...register('title')} />}
          </Field>
          <Field label="Cel zbiórki" error={errors.goal?.message}>
            {(p) => <Input {...p} placeholder="np. Wynajem sali, poczęstunek i dekoracje" {...register('goal')} />}
          </Field>
          <Field label="Krótki opis" error={errors.description?.message}>
            {(p) => <Textarea {...p} rows={2} placeholder="Co obejmuje składka?" {...register('description')} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Data rozpoczęcia" error={errors.startDate?.message}>
              {(p) => <Input {...p} type="date" min={existing ? undefined : today} {...register('startDate')} />}
            </Field>
            <Field label="Data zakończenia" error={errors.endDate?.message}>
              {(p) => <Input {...p} type="date" min={today} {...register('endDate')} />}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kwota od dziecka" error={errors.amountPerChild?.message} hint="Każde dziecko płaci tę samą kwotę">
              {(p) => <Input {...p} inputMode="decimal" placeholder="35,00 zł" {...register('amountPerChild')} />}
            </Field>
            <Field label="Liczba dzieci" hint={existing ? 'Uczestnicy ustaleni przy publikacji' : 'Wszystkie potwierdzone dzieci klasy'}>
              {(p) => <Input {...p} value={`${childrenCount} (cała klasa)`} readOnly disabled />}
            </Field>
          </div>
          <Controller
            control={control}
            name="allowPartialPayments"
            render={({ field }) => (
              <Toggle
                checked={!!field.value}
                onChange={field.onChange}
                label="Wpłaty w częściach"
                description="Kilku rodziców może złożyć się na jedno dziecko"
              />
            )}
          />
        </Card>

        <aside className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-bold">Podgląd zbiórki</h2>
          <AccentCard>
            <p className="text-[13px] font-semibold">Łącznie do zebrania</p>
            <p className="font-display text-[36px] leading-[42px] font-bold">{formatPLN(amount * childrenCount)}</p>
            <p className="mt-1 font-mono text-xs font-medium">
              {childrenCount} dzieci × {formatPLN(amount)}
            </p>
          </AccentCard>
          <Card>
            <h3 className="mb-3 text-[15px] font-semibold">Tablica po publikacji</h3>
            <div className="grid grid-cols-6 gap-2">
              {previewTiles.map((t, i) => (
                <ChildTile key={`${t}-${i}`} label={t} status="UNPAID" size="md" />
              ))}
            </div>
          </Card>
          <div className="rounded-[14px] border border-line bg-raised px-[22px] py-5">
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <Lock className="size-4" /> Osobne konto zbiórki
            </p>
            <p className="mt-1 text-[13px] text-muted">Po publikacji zbiórka dostanie własny numer IBAN (międzynarodowy numer rachunku bankowego).</p>
          </div>
        </aside>
      </div>
    </form>
  );
}
