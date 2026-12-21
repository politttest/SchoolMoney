import { ButtonLink } from '../components/ui/Button';
import { LogoMark } from '../components/layout/Logo';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <LogoMark className="size-12" />
      <h1 className="font-display text-[32px] font-bold">Nie ma takiej strony</h1>
      <p className="text-muted">Sprawdź adres albo wróć na pulpit.</p>
      <ButtonLink to="/">Wróć na pulpit</ButtonLink>
    </div>
  );
}
