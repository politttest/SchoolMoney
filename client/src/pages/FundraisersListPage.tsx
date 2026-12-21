import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useFundraisers } from '../api/hooks';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { ButtonLink } from '../components/ui/Button';
import { PageHeader } from '../components/ui/Card';
import { EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { TextTabs } from '../components/ui/Tabs';
import { FundraiserCard } from '../features/fundraisers/FundraiserCard';
import { PaymentModal } from '../features/fundraisers/PaymentModal';

type Filter = 'active' | 'closed' | 'all';

/** "Zbiórki" tab: all fundraisers of the user's classes. */
export function FundraisersListPage() {
  const { selected } = useSelectedClass();
  const [filter, setFilter] = useState<Filter>('active');
  const [onlyClass, setOnlyClass] = useState(false);
  const { data, isLoading, isError, refetch } = useFundraisers(onlyClass ? selected?.id : undefined);
  const [payFor, setPayFor] = useState<{ fundraiserId: string; childId: string } | null>(null);

  const list = (data ?? []).filter((f) => (filter === 'all' ? true : filter === 'active' ? f.status === 'ACTIVE' : f.status !== 'ACTIVE'));

  return (
    <>
      <PageHeader
        title="Zbiórki"
        subtitle="Wszystkie zbiórki klas, do których należą Twoje dzieci"
        actions={
          selected?.isTreasurer && (
            <ButtonLink to="/fundraisers/new" icon={<Plus className="size-4" />}>
              Nowa zbiórka
            </ButtonLink>
          )
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TextTabs
          label="Filtr zbiórek"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'active', label: 'Aktywne' },
            { value: 'closed', label: 'Zakończone' },
            { value: 'all', label: 'Wszystkie' },
          ]}
        />
        {selected && (
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={onlyClass} onChange={(e) => setOnlyClass(e.target.checked)} className="accent-[var(--accent-yellow)]" />
            Tylko klasa {selected.name}
          </label>
        )}
      </div>
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : list.length === 0 ? (
        <EmptyState
          title="Brak zbiórek"
          description={selected?.isTreasurer ? 'Utwórz pierwszą zbiórkę dla swojej klasy.' : 'Zbiórki pojawią się, gdy Skarbnik je utworzy.'}
        />
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {list.map((f) => {
            const child = f.myChildren.find((c) => c.remaining > 0) ?? f.myChildren[0];
            return <FundraiserCard key={f.id} f={f} child={child} onPay={(childId) => setPayFor({ fundraiserId: f.id, childId })} />;
          })}
        </div>
      )}
      {payFor && <PaymentModal open fundraiserId={payFor.fundraiserId} initialChildId={payFor.childId} onClose={() => setPayFor(null)} />}
    </>
  );
}
