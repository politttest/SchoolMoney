import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Check, Copy, FileText, Lock, Pencil, Plus, Undo2 } from 'lucide-react';
import { formatIban, type FundraiserDetail } from '@schoolmoney/shared';
import { errorMessage } from '../api/client';
import { endpoints, type TransactionKind } from '../api/endpoints';
import { useFundraiser, useFundraiserTransactions, useMoneyMutation } from '../api/hooks';
import { Button, ButtonLink } from '../components/ui/Button';
import { AccentCard, Card, KeyValueRow, PageHeader } from '../components/ui/Card';
import { Badge, EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { TextTabs } from '../components/ui/Tabs';
import { Table, Td, Th } from '../components/ui/Table';
import { ChildTile, TileLegend } from '../components/ui/Tiles';
import { useToast } from '../components/ui/Toast';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { paymentBadge } from '../features/fundraisers/FundraiserCard';
import { CloseFundraiserModal, DepositModal, InvoiceModal, WithdrawModal } from '../features/fundraisers/ManageModals';
import { PaymentModal } from '../features/fundraisers/PaymentModal';
import { ApiError } from '../api/client';
import { formatDateRange, formatDateShort, formatDateTime, formatPLN, initials } from '../lib/format';

type ModalKind = 'pay' | 'withdraw' | 'deposit' | 'invoice' | 'close' | null;

const statusBadge = { PAID: <Badge tone="success">Opłacone</Badge>, PARTIAL: <Badge>Częściowo</Badge>, UNPAID: <Badge tone="danger">Brak</Badge> };

function TransactionsTable({ fundraiserId }: { fundraiserId: string }) {
  const [kind, setKind] = useState<TransactionKind>('payments');
  const { data, isLoading, isError, refetch } = useFundraiserTransactions(fundraiserId, kind);
  return (
    <Card className="flex flex-col gap-4">
      <TextTabs
        label="Historia zbiórki"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'payments', label: 'Wpłaty' },
          { value: 'withdrawals', label: 'Wypłaty' },
          { value: 'refunds', label: 'Zwroty' },
        ]}
      />
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : data!.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Brak operacji</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{kind === 'withdrawals' ? 'Tytuł' : 'Dziecko'}</Th>
              <Th>{kind === 'refunds' ? 'Odbiorca' : kind === 'withdrawals' ? 'Wykonał(a)' : 'Wpłacił(a)'}</Th>
              <Th>Data</Th>
              <Th className="text-right">Kwota</Th>
              {kind === 'payments' && <Th className="pl-3">Status</Th>}
            </tr>
          </thead>
          <tbody>
            {data!.map((t) => {
              const negative = t.type === 'CONTRIBUTION_WITHDRAWAL' || t.type === 'TREASURER_WITHDRAWAL' || t.type === 'REFUND';
              return (
                <tr key={t.id}>
                  <Td className="font-medium">
                    {kind === 'withdrawals'
                      ? t.type === 'TREASURER_DEPOSIT'
                        ? `Zwrot: ${t.title ?? ''}`
                        : t.title
                      : t.child
                        ? `${t.child.firstName} ${t.child.lastName}`
                        : '—'}
                  </Td>
                  <Td className="text-muted">
                    {t.person.firstName} {t.person.lastName}
                  </Td>
                  <Td className="text-muted">{formatDateTime(t.createdAt)}</Td>
                  <Td className="text-right font-semibold">{formatPLN(negative && kind !== 'refunds' ? -t.amount : t.amount)}</Td>
                  {kind === 'payments' && (
                    <Td className="pl-3">
                      {t.type === 'CONTRIBUTION_WITHDRAWAL' ? <Badge tone="danger">Wycofano</Badge> : t.childStatus && statusBadge[t.childStatus]}
                    </Td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function TileBoard({ f, onPay }: { f: FundraiserDetail; onPay: (childId: string) => void }) {
  const toast = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = f.participants.find((p) => p.childId === selectedId);
  const { data: payments } = useFundraiserTransactions(f.id, 'payments');
  const withdraw = useMoneyMutation((childId: string) => endpoints.withdrawContribution(f.id, childId));
  const open = f.status === 'ACTIVE' && !f.isBlocked;
  const childPayments = payments?.filter((t) => t.child?.id === selectedId) ?? [];

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold">
            {f.paidCount} z {f.totalCount} dzieci opłaconych
          </h2>
          <p className="text-[13px] text-muted">Kliknij kratkę, aby zobaczyć kto, za kogo i kiedy zapłacił</p>
        </div>
        <TileLegend />
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-8" role="group" aria-label="Dzieci w zbiórce">
        {f.participants.map((p) => (
          <ChildTile
            key={p.childId}
            label={initials(p.firstName, p.lastName)}
            title={`${p.firstName} ${p.lastName}`}
            status={p.status}
            fill={p.paid / f.amountPerChild}
            selected={selectedId === p.childId}
            onClick={() => setSelectedId(selectedId === p.childId ? null : p.childId)}
          />
        ))}
      </div>
      {selected && (
        <div className="rounded-[12px] bg-sunken p-4" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {selected.firstName} {selected.lastName} {selected.isMine && <span className="text-[13px] font-normal text-muted">(Twoje dziecko)</span>}
              </p>
              <p className="text-[13px] text-muted">
                Wpłacono {formatPLN(selected.paid)} z {formatPLN(f.amountPerChild)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {open && selected.status !== 'PAID' && (
                <Button size="sm" onClick={() => onPay(selected.childId)}>
                  {selected.isMine ? 'Zapłać' : 'Zapłać za to dziecko'}
                </Button>
              )}
              {open && childPayments.some((t) => t.type === 'CONTRIBUTION') && selected.paid > 0 && (
                <Button
                  size="sm"
                  variant="soft"
                  icon={<Undo2 className="size-4" />}
                  loading={withdraw.isPending}
                  onClick={async () => {
                    try {
                      await withdraw.mutateAsync(selected.childId);
                      toast.success('Wpłata wycofana do Portfela');
                    } catch (e) {
                      toast.error(e instanceof ApiError && e.code === 'CONFLICT' ? 'Możesz wycofać tylko własne wpłaty' : errorMessage(e));
                    }
                  }}
                >
                  Wycofaj moją wpłatę
                </Button>
              )}
            </div>
          </div>
          {childPayments.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 text-[13px]">
              {childPayments.map((t) => (
                <li key={t.id} className="flex justify-between gap-3">
                  <span>
                    {t.type === 'CONTRIBUTION' ? 'Wpłata' : 'Wycofanie'} · {t.person.firstName} {t.person.lastName} · {formatDateTime(t.createdAt)}
                  </span>
                  <span className="font-semibold">{formatPLN(t.type === 'CONTRIBUTION' ? t.amount : -t.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

export function FundraiserPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { data: f, isLoading, isError, error, refetch } = useFundraiser(id);
  const [modal, setModal] = useState<ModalKind>(null);
  const [payChildId, setPayChildId] = useState<string | undefined>();
  const { select, classes } = useSelectedClass();

  // Opened via a link → the top-bar selector (and the role shown next to the name) follows the fundraiser's class.
  const classId = f?.classId;
  const isKnownClass = !!classId && classes.some((c) => c.id === classId);
  useEffect(() => {
    if (classId && isKnownClass) select(classId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, isKnownClass]);

  if (isLoading) return <Spinner />;
  if (isError)
    return error instanceof ApiError && error.status === 404 ? (
      <EmptyState title="Nie znaleziono zbiórki" action={<ButtonLink to="/fundraisers">Wróć do listy</ButtonLink>} />
    ) : (
      <ErrorState onRetry={refetch} />
    );
  const fr = f!;
  const open = fr.status === 'ACTIVE' && !fr.isBlocked;
  const myDue = fr.myChildren.find((c) => c.remaining > 0);
  const openPay = (childId?: string) => {
    setPayChildId(childId);
    setModal('pay');
  };

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {fr.logoUrl && <img src={fr.logoUrl} alt="" className="size-12 rounded-xl border border-line object-cover" />}
            {fr.title}
            {fr.isBlocked && <Badge tone="danger">Zablokowana</Badge>}
            {fr.status === 'CLOSED' && <Badge>Zamknięta</Badge>}
          </span>
        }
        subtitle={`${formatDateRange(fr.startDate, fr.endDate)} · Klasa ${fr.className} · składka ${formatPLN(fr.amountPerChild)} od dziecka`}
        actions={
          <>
            {fr.canManage && open && (
              <>
                <ButtonLink to={`/fundraisers/${fr.id}/edit`} variant="outline" icon={<Pencil className="size-4" />}>
                  Edytuj
                </ButtonLink>
                <Button variant="outline" icon={<ArrowUpRight className="size-4" />} onClick={() => setModal('withdraw')}>
                  Wypłać
                </Button>
              </>
            )}
            {open && myDue && (
              <Button icon={<Check className="size-4" />} onClick={() => openPay(myDue.childId)}>
                {myDue.status === 'PARTIAL' ? 'Dopłać' : 'Zapłać'} {formatPLN(myDue.remaining)} za {myDue.firstName}
              </Button>
            )}
          </>
        }
      />

      {fr.isBlocked && (
        <div role="alert" className="flex items-center gap-2 rounded-[12px] bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          <Lock className="size-4" /> Zbiórka została zablokowana przez administratora. Wpłaty i wypłaty są wstrzymane.
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <TileBoard f={fr} onPay={openPay} />
          {(fr.goal || fr.description) && (
            <Card>
              <p className="text-[13px] font-semibold text-muted">Cel zbiórki</p>
              <p className="mt-1 font-semibold">{fr.goal}</p>
              {fr.description && <p className="mt-1 text-sm text-muted">{fr.description}</p>}
            </Card>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <AccentCard>
            <p className="text-[13px] font-semibold">Saldo zbiórki</p>
            <p className="font-display text-[36px] leading-[42px] font-bold">{formatPLN(fr.balance)}</p>
            <button
              type="button"
              className="mt-2 flex items-center gap-2 font-mono text-xs font-medium"
              aria-label="Kopiuj numer konta zbiórki"
              onClick={() =>
                navigator.clipboard?.writeText(fr.accountNumber).then(
                  () => toast.success('Skopiowano numer konta'),
                  () => undefined,
                )
              }
            >
              {formatIban(fr.accountNumber)} <Copy className="size-3.5" />
            </button>
          </AccentCard>

          <Card className="py-2">
            <KeyValueRow label={`Cel (${fr.totalCount} × ${formatPLN(fr.amountPerChild)})`} value={formatPLN(fr.goalTotal)} />
            <KeyValueRow label="Wpłacono" value={formatPLN(fr.totalPaidIn)} />
            <KeyValueRow label="Wypłacono" value={formatPLN(-fr.totalWithdrawn)} />
            <KeyValueRow label="Brakuje" value={formatPLN(fr.missing)} />
          </Card>

          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">Faktury i rachunki</h2>
              {fr.canManage && (
                <button
                  type="button"
                  aria-label="Dodaj fakturę"
                  onClick={() => setModal('invoice')}
                  className="rounded-[6px] p-1 text-fg-accent hover:bg-raised"
                >
                  <Plus className="size-5" />
                </button>
              )}
            </div>
            {fr.invoices.length === 0 ? (
              <p className="text-[13px] text-muted">Brak dokumentów</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {fr.invoices.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-2 text-[13px]">
                    <FileText className="size-4 shrink-0 text-muted" />
                    <a href={inv.fileUrl} target="_blank" rel="noreferrer" className="flex-1 truncate hover:underline">
                      {inv.title}
                    </a>
                    <span className="font-semibold">{formatPLN(inv.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {fr.canManage && open && (
            <Card className="flex flex-col gap-2">
              <h2 className="text-[15px] font-semibold">Zarządzanie</h2>
              <p className="text-[13px] text-muted">Jesteś autorem tej zbiórki.</p>
              <Button variant="soft" icon={<ArrowDownLeft className="size-4" />} onClick={() => setModal('deposit')}>
                Wpłać środki na zbiórkę
              </Button>
              <Button variant="danger" onClick={() => setModal('close')}>
                Zamknij zbiórkę i zwróć środki
              </Button>
            </Card>
          )}

          {!fr.canManage && fr.myChildren.length > 0 && (
            <Card className="flex flex-col gap-2">
              <h2 className="text-[15px] font-semibold">Moje dzieci</h2>
              {fr.myChildren.map((c) => (
                <div key={c.childId} className="flex items-center justify-between gap-2 text-sm">
                  <span>{c.firstName}</span>
                  {paymentBadge(c, fr)}
                </div>
              ))}
            </Card>
          )}
        </aside>
      </div>

      <TransactionsTable fundraiserId={fr.id} />

      <p className="text-[13px] text-muted">
        Autor zbiórki: {fr.author.firstName} {fr.author.lastName} ·{' '}
        <Link to="/chat" className="font-semibold text-fg-accent">
          Napisz na czacie
        </Link>{' '}
        · ostatnia aktualizacja {formatDateShort(new Date().toISOString())}
      </p>

      {modal === 'pay' && <PaymentModal open fundraiserId={fr.id} initialChildId={payChildId} onClose={() => setModal(null)} />}
      <WithdrawModal fundraiser={fr} open={modal === 'withdraw'} onClose={() => setModal(null)} />
      <DepositModal fundraiser={fr} open={modal === 'deposit'} onClose={() => setModal(null)} />
      <InvoiceModal fundraiser={fr} open={modal === 'invoice'} onClose={() => setModal(null)} />
      <CloseFundraiserModal fundraiser={fr} open={modal === 'close'} onClose={() => setModal(null)} />
    </>
  );
}
