import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { childSchema, type ChildDto, type ChildInput } from '@schoolmoney/shared';
import { endpoints } from '../../api/endpoints';
import { CHILD_KEYS, useApiMutation } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { Field, FormError, Input } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { todayIso } from '../../lib/format';
import { applyApiError } from '../../lib/forms';

/** Create or edit a child (Account – Rodzic: full CRUD, name / surname / birth date). */
export function ChildFormModal({ open, onClose, child }: { open: boolean; onClose: () => void; child?: ChildDto | null }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={child ? 'Edytuj dziecko' : 'Dodaj dziecko'}
      subtitle={child ? undefined : 'Po dodaniu przypisz dziecko do klasy kodem od Skarbnika.'}
    >
      <ChildForm key={child?.id ?? 'new'} child={child} onDone={onClose} />
    </Modal>
  );
}

function ChildForm({ child, onDone }: { child?: ChildDto | null; onDone: () => void }) {
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChildInput>({
    resolver: zodResolver(childSchema),
    defaultValues: { firstName: child?.firstName ?? '', lastName: child?.lastName ?? '', birthDate: child?.birthDate ?? '' },
  });
  const mutation = useApiMutation((values: ChildInput) => (child ? endpoints.updateChild(child.id, values) : endpoints.createChild(values)), CHILD_KEYS);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await mutation.mutateAsync(values);
      toast.success(child ? 'Zapisano zmiany' : `Dodano dziecko: ${values.firstName}`);
      onDone();
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Imię dziecka" error={errors.firstName?.message}>
          {(p) => <Input {...p} {...register('firstName')} />}
        </Field>
        <Field label="Nazwisko dziecka" error={errors.lastName?.message}>
          {(p) => <Input {...p} {...register('lastName')} />}
        </Field>
      </div>
      <Field label="Data urodzenia" error={errors.birthDate?.message}>
        {(p) => <Input {...p} type="date" max={todayIso()} {...register('birthDate')} />}
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        {child ? 'Zapisz zmiany' : 'Dodaj dziecko'}
      </Button>
    </form>
  );
}
