import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus } from 'lucide-react';
import { childSchema, LIMITS, type ChildDto, type ChildInput } from '@schoolmoney/shared';
import { errorMessage } from '../../api/client';
import { endpoints } from '../../api/endpoints';
import { CHILD_KEYS, useApiMutation } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { Avatar } from '../../components/ui/feedback';
import { Field, FormError, Input } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { initials, todayIso } from '../../lib/format';
import { applyApiError } from '../../lib/forms';

/** Create or edit a child (Account – Rodzic: full CRUD, name / surname / avatar / birth date). */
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
  const [uploading, setUploading] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ChildInput>({
    resolver: zodResolver(childSchema),
    defaultValues: {
      firstName: child?.firstName ?? '',
      lastName: child?.lastName ?? '',
      birthDate: child?.birthDate ?? '',
      avatarUrl: child?.avatarUrl ?? '',
    },
  });
  const avatarUrl = watch('avatarUrl');

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) return toast.error('Dozwolone formaty: PNG, JPG, SVG');
    if (file.size > LIMITS.LOGO_MAX_BYTES) return toast.error('Zdjęcie może mieć maksymalnie 2 MB');
    setUploading(true);
    try {
      const { url } = await endpoints.upload(file);
      setValue('avatarUrl', url);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };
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
      <div className="flex items-center gap-4">
        <label className="flex cursor-pointer items-center gap-4">
          <span className="flex size-[64px] items-center justify-center overflow-hidden rounded-[10px] border-[1.5px] border-dashed border-accent bg-raised text-fg-accent">
            {avatarUrl ? (
              <Avatar text={initials(watch('firstName') || '?', watch('lastName') || '')} src={avatarUrl} size={64} square />
            ) : (
              <Plus className="size-6" />
            )}
          </span>
          <span>
            <span className="block text-[15px] font-semibold">{uploading ? 'Wgrywanie…' : 'Zdjęcie (opcjonalnie)'}</span>
            <span className="block text-[13px] text-muted">PNG, JPG lub SVG, najwyżej 2 MB</span>
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/svg+xml"
            className="sr-only"
            aria-label="Zdjęcie dziecka"
            onChange={(e) => onPhoto(e.target.files?.[0])}
          />
        </label>
        {avatarUrl && (
          <Button type="button" size="sm" variant="soft" onClick={() => setValue('avatarUrl', '')}>
            Usuń zdjęcie
          </Button>
        )}
      </div>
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
      <Button type="submit" loading={isSubmitting} disabled={uploading} className="w-full">
        {child ? 'Zapisz zmiany' : 'Dodaj dziecko'}
      </Button>
    </form>
  );
}
