import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema, type LoginInput, type RegisterInput } from '@schoolmoney/shared';
import { useAuth } from '../auth/AuthContext';
import { LogoMark } from '../components/layout/Logo';
import { ThemeToggle } from '../components/layout/TopBar';
import { Button } from '../components/ui/Button';
import { Checkbox, Field, FormError, Input, Segmented } from '../components/ui/form';
import { cn } from '../lib/cn';
import { applyApiError } from '../lib/forms';

const HERO_TILES = ['ZN', 'AK', 'BW', 'MP', 'JL*', 'OS', 'HD', 'FM', 'LZ', 'IK*', 'TG', 'NC', 'WB', 'ER*', 'KJ', 'PA', 'DR*', 'MT'];

function Hero() {
  return (
    <aside className="relative hidden flex-col justify-between bg-accent p-14 text-on-accent lg:flex lg:w-[44%]">
      <div className="flex items-center gap-2.5">
        <LogoMark color="var(--text-on-yellow)" />
        <span className="font-display text-[19px] font-bold">SchoolMoney</span>
      </div>
      <div>
        <div className="mb-8 grid w-fit grid-cols-6 gap-2" aria-hidden>
          {HERO_TILES.map((t) => {
            const dashed = t.endsWith('*');
            return (
              <span
                key={t}
                className={cn(
                  'flex size-[72px] items-center justify-center rounded-[8px] font-mono text-[15px] font-medium',
                  dashed ? 'border-[1.5px] border-dashed border-on-accent' : 'bg-[#101c3d] text-[#e89b0c]',
                )}
              >
                {t.replace('*', '')}
              </span>
            );
          })}
        </div>
        <p className="font-display text-[56px] leading-[1.05] font-bold">
          Każde dziecko
          <br />
          to jedna kratka.
        </p>
        <p className="mt-6 max-w-md text-[17px] leading-relaxed">
          Zbiórki klasowe bez gonienia za gotówką. Widzisz, kto zapłacił, za kogo i na co poszły pieniądze.
        </p>
      </div>
    </aside>
  );
}

function LoginForm() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const user = await login(values);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(user.role === 'ADMIN' ? '/admin' : (from ?? '/'), { replace: true });
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-[32px] font-bold">Witaj ponownie</h1>
        <p className="text-[15px] text-muted">Zaloguj się, aby zobaczyć zbiórki swojej klasy.</p>
      </div>
      <FormError message={formError} />
      <Field label="Adres e-mail" error={errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" placeholder="marta.nowak@example.com" {...register('email')} />}
      </Field>
      <Field label="Hasło" error={errors.password?.message}>
        {(p) => <Input {...p} type="password" autoComplete="current-password" {...register('password')} />}
      </Field>
      <Button type="submit" loading={isSubmitting} className="mt-1 w-full">
        Zaloguj się
      </Button>
      {import.meta.env.VITE_USE_MOCKS !== 'false' && (
        <p className="rounded-[8px] bg-raised px-3 py-2 text-xs text-muted">
          Tryb demo: <b>marta.nowak@example.com</b> (Skarbnik 3B) lub <b>admin@schoolmoney.pl</b>, hasło <b>password123</b>
        </p>
      )}
    </form>
  );
}

function RegisterForm() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { classCode: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await registerUser(values);
      // child + class are added in the next step (Moje konto)
      navigate(values.classCode ? `/account?code=${encodeURIComponent(values.classCode)}` : '/account', { replace: true });
    } catch (e) {
      setFormError(applyApiError(e, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-[32px] font-bold">Załóż konto rodzica</h1>
        <p className="text-[15px] text-muted">Dzieci i klasę dodasz w następnym kroku.</p>
      </div>
      <FormError message={formError} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Imię" error={errors.firstName?.message}>
          {(p) => <Input {...p} autoComplete="given-name" placeholder="Marta" {...register('firstName')} />}
        </Field>
        <Field label="Nazwisko" error={errors.lastName?.message}>
          {(p) => <Input {...p} autoComplete="family-name" placeholder="Nowak" {...register('lastName')} />}
        </Field>
      </div>
      <Field label="Adres e-mail" error={errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" placeholder="marta.nowak@example.com" {...register('email')} />}
      </Field>
      <Field label="Hasło" error={errors.password?.message} hint="Minimum 8 znaków, w tym litera i cyfra">
        {(p) => <Input {...p} type="password" autoComplete="new-password" {...register('password')} />}
      </Field>
      <Field label="Kod klasy (opcjonalnie)" error={errors.classCode?.message}>
        {(p) => <Input {...p} placeholder="3B-K7QX" className="uppercase placeholder:normal-case" {...register('classCode')} />}
      </Field>
      <Checkbox label="Akceptuję regulamin i politykę prywatności" error={errors.acceptTerms?.message} {...register('acceptTerms')} />
      <Button type="submit" loading={isSubmitting} className="w-full">
        Załóż konto
      </Button>
    </form>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-screen bg-app">
      <Hero />
      <main className="relative flex flex-1 items-center justify-center px-4 py-12">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-[420px]">
          <Link to="/login" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <LogoMark />
            <span className="font-display text-[19px] font-bold">SchoolMoney</span>
          </Link>
          <Segmented
            label="Logowanie lub rejestracja"
            value={mode}
            onChange={(m) => navigate(m === 'login' ? '/login' : '/register')}
            options={[
              { value: 'login', label: 'Logowanie' },
              { value: 'register', label: 'Rejestracja' },
            ]}
            className="mb-8"
          />
          {mode === 'login' ? <LoginForm /> : <RegisterForm />}
        </div>
      </main>
    </div>
  );
}
