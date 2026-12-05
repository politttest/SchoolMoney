import { useState } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { endpoints } from '../api/endpoints';
import { useChildren, useDashboard, useFundraisers, useMoneyMutation } from '../api/hooks';
import { errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { Button, ButtonLink } from '../components/ui/Button';
import { AccentCard, Card, PageHeader, SectionTitle, StatCard } from '../components/ui/Card';
import { Avatar, EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { useToast } from '../components/ui/Toast';
import { ChildFormModal } from '../features/children/ChildFormModal';
import { FundraiserCard } from '../features/fundraisers/FundraiserCard';
import { PaymentModal } from '../features/fundraisers/PaymentModal';
import { cn } from '../lib/cn';
import { formatDateLong, formatDateShort, formatPLN, initials, plural } from '../lib/format';
import type { ChildDto } from '@schoolmoney/shared';

/** Polish vocative is irregular; "Marta" -> "Marto" covers the common -a names. */
const vocative = (name: string) => (name.endsWith('a') ? `${name.slice(0, -1)}o` : name);

export function DashboardPage() {
  const { user } = useAuth();
  const { selected } = useSelectedClass();
  const toast = useToast();
  const dashboard = useDashboard();
  const fundraisers = useFundraisers();
  const children = useChildren();
  const [payFor, setPayFor] = useState<{ fundraiserId: string; childId: string } | null>(null);
  const [childModal, setChildModal] = useState<{ open: boolean; child?: ChildDto | null }>({ open: false });
  const payAll = useMoneyMutation(endpoints.payAll);

  if (dashboard.isLoading || fundraisers.isLoading) return <Spinner />;
  if (dashboard.isError || fundraisers.isError) return <ErrorState onRetry={() => (dashboard.refetch(), fundraisers.refetch())} />;
  const d = dashboard.data!;

  // one card per (active fundraiser, my child); fundraisers without my children are listed in "Zbiórki"
  const cards = fundraisers
    .data!.filter((f) => f.status === 'ACTIVE')
    .flatMap((f) => (f.myChildren.length ? f.myChildren.map((c) => ({ f, c })) : []))
    .sort((a, b) => Number(a.c.status === 'PAID') - Number(b.c.status === 'PAID') || a.f.endDate.localeCompare(b.f.endDate));

  const onPayAll = async () => {
    try {
      const r = await payAll.mutateAsync(undefined);
      toast.success(`Opłacono wszystko: ${formatPLN(r.paidAmount)}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      <PageHeader
        title={`Dzień dobry, ${vocative(user!.firstName)}`}
        subtitle={
          d.amountDue > 0
            ? `Masz ${d.dueFundraisers} ${plural(d.dueFundraisers, ['zbiórkę', 'zbiórki', 'zbiórek'])} do opłacenia na łączną kwotę ${formatPLN(d.amountDue)}.`
            : 'Wszystkie zbiórki są opłacone. Dziękujemy!'
        }
        actions={
          selected?.isTreasurer && (
            <ButtonLink to="/fundraisers/new" icon={<Plus className="size-4" />}>
              Nowa zbiórka
            </ButtonLink>
          )
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <AccentCard className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">Do zapłaty</p>
          <p className="font-display text-[36px] leading-[42px] font-bold">{formatPLN(d.amountDue)}</p>
          <p className="text-[13px]">
            {d.dueFundraisers > 0
              ? `${d.dueFundraisers} ${plural(d.dueFundraisers, ['zbiórka', 'zbiórki', 'zbiórek'])}, najbliższy termin ${formatDateLong(d.nearestDeadline!).replace(/ \d{4}$/, '')}`
              : 'Brak zaległości'}
          </p>
          {d.amountDue > 0 && (
            <Button variant="dark" className="mt-1 w-fit" icon={<Check className="size-4" />} loading={payAll.isPending} onClick={onPayAll}>
              Zapłać wszystko
            </Button>
          )}
        </AccentCard>
        <StatCard
          label="Opłacone w tym roku"
          value={formatPLN(d.paidThisYear)}
          hint={`${d.paidFundraisersThisYear} ${plural(d.paidFundraisersThisYear, ['zbiórka', 'zbiórki', 'zbiórek'])}, ${d.childrenCount} ${plural(d.childrenCount, ['dziecko', 'dzieci', 'dzieci'])}`}
        />
        <StatCard
          label="Portfel"
          value={formatPLN(d.walletBalance)}
          hint={d.lastRefundTitle ? `Zwrot ze zbiórki „${d.lastRefundTitle}”` : 'Zwroty ze zbiórek trafiają tutaj'}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-3" aria-labelledby="active-title">
          <h2 id="active-title" className="font-display text-xl font-bold">
            Aktywne zbiórki
          </h2>
          {cards.length === 0 ? (
            <EmptyState title="Brak aktywnych zbiórek" description="Gdy Skarbnik klasy utworzy zbiórkę, zobaczysz ją tutaj." />
          ) : (
            cards.map(({ f, c }) => (
              <FundraiserCard key={`${f.id}-${c.childId}`} f={f} child={c} onPay={(childId) => setPayFor({ fundraiserId: f.id, childId })} />
            ))
          )}
        </section>

        <aside className="flex flex-col gap-3">
          <SectionTitle>Moje dzieci</SectionTitle>
          <Card className="flex flex-col gap-3">
            {children.data?.map((c) => (
              <div key={c.id} className="flex items-center gap-3">
                <Avatar text={initials(c.firstName, c.lastName)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {c.firstName} {c.lastName}
                  </p>
                  <p className="text-[13px] text-muted">
                    {c.class ? `Klasa ${c.class.name}${c.enrollmentStatus === 'PENDING' ? ' · oczekuje' : ''}` : 'Bez klasy'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Edytuj: ${c.firstName}`}
                  onClick={() => setChildModal({ open: true, child: c })}
                  className="rounded-[6px] p-1 text-muted hover:bg-raised hover:text-fg"
                >
                  <Pencil className="size-4" />
                </button>
              </div>
            ))}
            <Button variant="soft" className="w-full" icon={<Plus className="size-4" />} onClick={() => setChildModal({ open: true, child: null })}>
              Dodaj dziecko
            </Button>
          </Card>

          <SectionTitle>Ostatnie operacje</SectionTitle>
          <Card className="py-2">
            {d.recentOperations.length === 0 && <p className="py-3 text-sm text-muted">Brak operacji</p>}
            {d.recentOperations.map((op) => (
              <div key={op.id} className="flex items-center gap-3 border-b border-line py-[11px] text-sm last:border-b-0">
                <p className="min-w-0 flex-1 truncate font-medium">{op.title}</p>
                <p className="w-[52px] text-muted">{formatDateShort(op.createdAt)}</p>
                <p className={cn('w-[92px] text-right font-semibold', op.amount > 0 && 'text-success')}>{formatPLN(op.amount, { sign: true })}</p>
              </div>
            ))}
          </Card>
        </aside>
      </div>

      {payFor && <PaymentModal open fundraiserId={payFor.fundraiserId} initialChildId={payFor.childId} onClose={() => setPayFor(null)} />}
      <ChildFormModal open={childModal.open} child={childModal.child} onClose={() => setChildModal({ open: false })} />
    </>
  );
}
