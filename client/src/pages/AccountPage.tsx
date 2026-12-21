import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Lock, LogOut, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  bankAccountSchema,
  formatIban,
  joinClassSchema,
  profileSchema,
  type BankAccountInput,
  type ChildDto,
  type JoinClassInput,
  type ProfileInput,
} from '@schoolmoney/shared';
import { errorMessage } from '../api/client';
import { endpoints } from '../api/endpoints';
import { CHILD_KEYS, qk, useApiMutation, useChildren } from '../api/hooks';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui/Button';
import { Card, PageHeader, SectionTitle } from '../components/ui/Card';
import { Avatar, Badge, EmptyState, Spinner } from '../components/ui/feedback';
import { Field, FormError, Input, Select } from '../components/ui/form';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';
import { ChildFormModal } from '../features/children/ChildFormModal';
import { formatDateNumeric, formatPLN, initials, plural } from '../lib/format';
import { applyApiError } from '../lib/forms';

function ProfileCard() {
  const { user } = useAuth();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileInput>({
    resolver: zodResolver(profileSchema),
    values: { firstName: user!.firstName, lastName: user!.lastName, email: user!.email, phone: user!.phone ?? '' },
  });
  const mutation = useApiMutation(endpoints.updateProfile, [qk.me]);
  const isTreasurer = user!.treasurerOfClassIds.length > 0;

  return (
    <Card>
      <form
        id="profile-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await mutation.mutateAsync(v);
            toast.success('Zapisano dane profilu');
          } catch (e) {
            setFormError(applyApiError(e, setError));
          }
        })}
      >
        <h2 className="font-display text-xl font-bold">Dane profilu</h2>
        <div className="flex items-center gap-4">
          <span className="flex size-16 items-center justify-center rounded-full bg-accent font-display text-2xl font-bold text-on-accent">
            {initials(user!.firstName, user!.lastName)}
          </span>
          <div>
            <p className="text-[17px] font-semibold">
              {user!.firstName} {user!.lastName}
            </p>
            <Badge>{isTreasurer ? 'Skarbnik' : 'Rodzic'}</Badge>
          </div>
        </div>
        <FormError message={formError} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Imię" error={errors.firstName?.message}>
            {(p) => <Input {...p} {...register('firstName')} />}
          </Field>
          <Field label="Nazwisko" error={errors.lastName?.message}>
            {(p) => <Input {...p} {...register('lastName')} />}
          </Field>
        </div>
        <Field label="Adres e-mail" error={errors.email?.message}>
          {(p) => <Input {...p} type="email" {...register('email')} />}
        </Field>
        <Field label="Telefon" error={errors.phone?.message}>
          {(p) => <Input {...p} type="tel" placeholder="+48 500 000 000" {...register('phone')} />}
        </Field>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty} variant="outline" className="sm:hidden">
          Zapisz zmiany
        </Button>
      </form>
    </Card>
  );
}

function BankCard() {
  const { user } = useAuth();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<BankAccountInput>({
    resolver: zodResolver(bankAccountSchema),
    values: { iban: user!.externalIban ? formatIban(user!.externalIban) : '' },
  });
  const mutation = useApiMutation(endpoints.setBankAccount, [qk.me, qk.wallet]);
  return (
    <Card>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await mutation.mutateAsync(v);
            toast.success('Zapisano rachunek bankowy');
          } catch (e) {
            setFormError(applyApiError(e, setError));
          }
        })}
      >
        <h2 className="flex items-center gap-2 text-[15px] font-semibold">
          <Lock className="size-4" /> Rachunek bankowy
        </h2>
        <p className="text-[13px] text-muted">Z niego płacisz za zbiórki i na niego wypłacasz środki.</p>
        <FormError message={formError} />
        <Field label="Numer rachunku" error={errors.iban?.message}>
          {(p) => <Input {...p} placeholder="PL00 0000 0000 0000 0000 0000 0000" {...register('iban')} />}
        </Field>
        <Button type="submit" variant="soft" loading={isSubmitting}>
          Zapisz rachunek
        </Button>
      </form>
    </Card>
  );
}

function ChildCard({ child, onEdit, onLeave, onDelete }: { child: ChildDto; onEdit: () => void; onLeave: () => void; onDelete: () => void }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar text={initials(child.firstName, child.lastName)} src={child.avatarUrl} size={56} square />
        <div className="min-w-0 flex-1">
          <p className="text-[19px] font-semibold">
            {child.firstName} {child.lastName}
          </p>
          <p className="text-[13px] text-muted">
            {child.class ? `Klasa ${child.class.name} · ${child.class.schoolName}` : 'Nieprzypisane do klasy'}
            {child.birthDate ? ` · ur. ${formatDateNumeric(child.birthDate)}` : ''}
          </p>
        </div>
        {child.class?.isTreasurer && child.enrollmentStatus === 'ACTIVE' ? (
          <Badge>Skarbnik tej klasy</Badge>
        ) : child.enrollmentStatus === 'ACTIVE' ? (
          <Badge tone="success">Potwierdzone</Badge>
        ) : child.enrollmentStatus === 'PENDING' ? (
          <Badge>Czeka na Skarbnika</Badge>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-[13px] text-muted">
          {child.activeFundraisers} {plural(child.activeFundraisers, ['aktywna zbiórka', 'aktywne zbiórki', 'aktywnych zbiórek'])} ·{' '}
          {formatPLN(child.amountDue)} do zapłaty
        </p>
        <Button variant="soft" icon={<Pencil className="size-4" />} onClick={onEdit}>
          Edytuj
        </Button>
        {child.class ? (
          <Button variant="danger" icon={<LogOut className="size-4" />} onClick={onLeave}>
            Wypisz
          </Button>
        ) : (
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={onDelete}>
            Usuń
          </Button>
        )}
      </div>
    </Card>
  );
}

function JoinClassCard({ children }: { children: ChildDto[] }) {
  const toast = useToast();
  const [params] = useSearchParams();
  const free = children.filter((c) => !c.class);
  const [childId, setChildId] = useState(free[0]?.id ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<JoinClassInput>({
    resolver: zodResolver(joinClassSchema),
    defaultValues: { code: params.get('code') ?? '' },
  });
  const mutation = useApiMutation((v: JoinClassInput) => endpoints.joinClass(childId || free[0]?.id, v), CHILD_KEYS);

  return (
    <div className="rounded-[14px] border border-line bg-raised px-[22px] py-5">
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            const res = await mutation.mutateAsync(v);
            toast.success(
              res.enrollmentStatus === 'ACTIVE'
                ? `${res.firstName} dołącza do klasy ${res.class?.name}`
                : `Wysłano prośbę. Skarbnik klasy ${res.class?.name} musi ją potwierdzić.`,
            );
            reset({ code: '' });
          } catch (e) {
            setFormError(applyApiError(e, setError));
          }
        })}
      >
        <h2 className="text-[15px] font-semibold">Przypisz dziecko do klasy</h2>
        {free.length === 0 ? (
          <p className="text-[13px] text-muted">Wszystkie dzieci są przypisane. Dodaj kolejne dziecko, aby dołączyć do innej klasy.</p>
        ) : (
          <>
            <FormError message={formError} />
            {free.length > 1 && (
              <Field label="Dziecko">
                {(p) => (
                  <Select {...p} value={childId} onChange={(e) => setChildId(e.target.value)}>
                    {free.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.firstName} {c.lastName}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <div className="flex items-start gap-3">
              <Field
                label={free.length === 1 ? `Kod od Skarbnika dla: ${free[0].firstName}` : 'Kod od Skarbnika'}
                error={errors.code?.message}
                className="flex-1"
              >
                {(p) => <Input {...p} placeholder="np. 3B-K7QX" className="uppercase placeholder:normal-case" {...register('code')} />}
              </Field>
              <Button type="submit" loading={isSubmitting} className="mt-[26px]">
                Dołącz
              </Button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

export function AccountPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: children, isLoading } = useChildren();
  const [childModal, setChildModal] = useState<{ open: boolean; child?: ChildDto | null }>({ open: false });
  const [confirm, setConfirm] = useState<{ kind: 'leave' | 'delete'; child: ChildDto } | null>(null);
  const leave = useApiMutation((id: string) => endpoints.leaveClass(id), CHILD_KEYS);
  const remove = useApiMutation((id: string) => endpoints.deleteChild(id), CHILD_KEYS);

  return (
    <>
      <PageHeader
        title="Moje konto"
        subtitle="Dane profilu, dzieci i rachunek bankowy do płatności"
        actions={
          <>
            <Button variant="outline" icon={<LogOut className="size-4" />} onClick={() => (logout(), navigate('/login'))}>
              Wyloguj
            </Button>
            <Button type="submit" form="profile-form" icon={<Check className="size-4" />} className="hidden sm:inline-flex">
              Zapisz zmiany
            </Button>
          </>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[420px_1fr]">
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <BankCard />
        </div>
        <section className="flex flex-col gap-3">
          <SectionTitle
            action={
              <Button icon={<Plus className="size-4" />} onClick={() => setChildModal({ open: true, child: null })}>
                Dodaj dziecko
              </Button>
            }
          >
            Moje dzieci
          </SectionTitle>
          {isLoading ? (
            <Spinner />
          ) : children!.length === 0 ? (
            <EmptyState title="Nie dodano jeszcze dzieci" description="Dodaj dziecko, a potem przypisz je do klasy kodem od Skarbnika." />
          ) : (
            children!.map((c) => (
              <ChildCard
                key={c.id}
                child={c}
                onEdit={() => setChildModal({ open: true, child: c })}
                onLeave={() => setConfirm({ kind: 'leave', child: c })}
                onDelete={() => setConfirm({ kind: 'delete', child: c })}
              />
            ))
          )}
          <JoinClassCard key={children?.map((c) => c.id + (c.class?.id ?? '')).join()} children={children ?? []} />
        </section>
      </div>

      <ChildFormModal open={childModal.open} child={childModal.child} onClose={() => setChildModal({ open: false })} />
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.kind === 'leave' ? 'Wypisać dziecko z klasy?' : 'Usunąć dziecko?'}>
        <p className="mb-5 text-sm text-muted">
          {confirm?.kind === 'leave'
            ? `${confirm.child.firstName} przestanie uczestniczyć w nowych zbiórkach klasy ${confirm.child.class?.name}. Historia wpłat zostaje zachowana.`
            : `Dane dziecka ${confirm?.child.firstName} zostaną usunięte z systemu.`}
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => setConfirm(null)}>
            Anuluj
          </Button>
          <Button
            variant="danger"
            loading={leave.isPending || remove.isPending}
            onClick={async () => {
              if (!confirm) return;
              try {
                if (confirm.kind === 'leave') await leave.mutateAsync(confirm.child.id);
                else await remove.mutateAsync(confirm.child.id);
                toast.success(confirm.kind === 'leave' ? `Wypisano: ${confirm.child.firstName}` : `Usunięto: ${confirm.child.firstName}`);
                setConfirm(null);
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            {confirm?.kind === 'leave' ? 'Wypisz' : 'Usuń'}
          </Button>
        </div>
      </Modal>
    </>
  );
}
