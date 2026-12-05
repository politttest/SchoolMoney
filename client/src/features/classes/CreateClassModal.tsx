import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { createClassSchema, type CreateClassInput } from '@schoolmoney/shared';
import { endpoints } from '../../api/endpoints';
import { qk, useApiMutation } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { Field, FormError, Input } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { applyApiError } from '../../lib/forms';

function defaultSchoolYear() {
  const now = new Date();
  const start = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}

/** "Klasa" module: creating a class makes the current user its Skarbnik. */
export function CreateClassModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateClassInput>({
    resolver: zodResolver(createClassSchema),
    defaultValues: { name: '', schoolName: '', schoolYear: defaultSchoolYear() },
  });
  const mutation = useApiMutation(endpoints.createClass, [qk.classes, qk.me]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const cls = await mutation.mutateAsync(values);
      toast.success(`Utworzono klasę ${cls.name}. Jesteś jej Skarbnikiem.`);
      reset();
      onClose();
      onCreated?.(cls.id);
      navigate(`/classes/${cls.id}`);
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <Modal open={open} onClose={onClose} title="Nowa klasa" subtitle="Po utworzeniu klasy zostaniesz jej Skarbnikiem i dostaniesz kod dostępu dla rodziców.">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nazwa klasy" error={errors.name?.message}>
            {(p) => <Input {...p} placeholder="np. 3B" {...register('name')} />}
          </Field>
          <Field label="Rok szkolny" error={errors.schoolYear?.message}>
            {(p) => <Input {...p} placeholder="2026/27" {...register('schoolYear')} />}
          </Field>
        </div>
        <Field label="Szkoła" error={errors.schoolName?.message}>
          {(p) => <Input {...p} placeholder="np. Szkoła Podstawowa nr 12 w Łodzi" {...register('schoolName')} />}
        </Field>
        <Button type="submit" loading={isSubmitting} className="w-full">
          Utwórz klasę
        </Button>
      </form>
    </Modal>
  );
}
