import type { FieldValues, Path, Resolver, UseFormSetError } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ApiError, errorMessage } from '../api/client';

/**
 * zodResolver with correct input/output typing for schemas that transform values
 * (e.g. money "35,00" -> 3500). Form fields use z.input, onSubmit receives z.output.
 */
export function zodForm<S extends z.ZodTypeAny>(schema: S): Resolver<z.input<S> & FieldValues, unknown, z.output<S>> {
  return zodResolver(schema) as unknown as Resolver<z.input<S> & FieldValues, unknown, z.output<S>>;
}

/**
 * Maps a backend error onto a react-hook-form form:
 * fieldErrors -> per-field messages, anything else -> returned as a form-level message.
 */
export function applyApiError<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>): string | null {
  if (error instanceof ApiError && error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
    for (const [field, message] of Object.entries(error.fieldErrors)) {
      setError(field as Path<T>, { type: 'server', message });
    }
    return null;
  }
  return errorMessage(error);
}
