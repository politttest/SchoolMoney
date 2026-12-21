import { useEffect, useMemo, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Check, Copy, FileText, LogOut, Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import type { ChildDto, ClassChildRow } from '@schoolmoney/shared';
import { ApiError, errorMessage } from '../api/client';
import { endpoints } from '../api/endpoints';
import { CHILD_KEYS, qk, useApiMutation, useChildren, useClassChildren, useClassDetail, usePendingEnrollments } from '../api/hooks';
import { useSelectedClass } from '../components/layout/SelectedClass';
import { Button, ButtonLink } from '../components/ui/Button';
import { AccentCard, Card, PageHeader } from '../components/ui/Card';
import { Avatar, Badge, EmptyState, ErrorState, Spinner } from '../components/ui/feedback';
import { Input } from '../components/ui/form';
import { Modal } from '../components/ui/Modal';
import { Table, Td, Th } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { ChildFormModal } from '../features/children/ChildFormModal';
import { CreateClassModal } from '../features/classes/CreateClassModal';
import { cn } from '../lib/cn';
import { formatDateLong, formatDateNumeric, formatDateShort, formatPLN, fullName, initials, plural } from '../lib/format';

/** /classes without id: go to the selected class, or explain how to get one. */
export function ClassIndexPage() {
  const { selected, isLoading } = useSelectedClass();
  const [creating, setCreating] = useState(false);
  if (isLoading) return <Spinner />;
  if (selected) return <Navigate to={`/classes/${selected.id}`} replace />;
  return (
    <>
      <PageHeader title="Klasa" subtitle="Nie należysz jeszcze do żadnej klasy" />
      <EmptyState
        title="Dołącz do klasy albo utwórz nową"
        description="Aby dołączyć, dodaj dziecko w „Moje konto” i wpisz kod od Skarbnika. Jeśli jesteś Skarbnikiem — utwórz klasę i przekaż kod rodzicom."
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <ButtonLink to="/account" variant="outline">
              Mam kod od Skarbnika
            </ButtonLink>
            <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              Utwórz klasę
            </Button>
          </div>
        }
      />
      <CreateClassModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function PendingRequests({ classId }: { classId: string }) {
  const toast = useToast();
  const { data = [] } = usePendingEnrollments(classId);
  const keys = [qk.pending(classId), qk.classChildren(classId), qk.classDetail(classId), ['fundraisers']] as const;
  const approve = useApiMutation((id: string) => endpoints.approveEnrollment(classId, id), keys);
  const reject = useApiMutation((id: string) => endpoints.rejectEnrollment(classId, id), keys);
  const act = async (fn: typeof approve, id: string, msg: string) => {
    try {
      await fn.mutateAsync(id);
      toast.success(msg);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">Czekają na potwierdzenie</h2>
        {data.length > 0 && <Badge>{`${data.length} ${plural(data.length, ['prośba', 'prośby', 'próśb'])}`}</Badge>}
      </div>
      {data.length === 0 && <p className="text-sm text-muted">Brak nowych próśb o dołączenie.</p>}
      {data.map((p) => (
        <div key={p.enrollmentId} className="flex flex-wrap items-center gap-3">
          <Avatar text={initials(p.child.firstName, p.child.lastName)} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{fullName(p.child)}</p>
            <p className="text-[13px] text-muted">
              Rodzic: {fullName(p.parent)} · kod użyty {formatDateShort(p.requestedAt)}
            </p>
          </div>
          <Button variant="soft" onClick={() => act(reject, p.enrollmentId, `Odrzucono: ${p.child.firstName}`)}>
            Odrzuć
          </Button>
          <Button icon={<Check className="size-4" />} onClick={() => act(approve, p.enrollmentId, `${p.child.firstName} dołącza do klasy`)}>
            Potwierdź
          </Button>
        </div>
      ))}
    </Card>
  );
}

function ChildrenTable({ classId, isTreasurer }: { classId: string; isTreasurer: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<ChildDto | null>(null);
  const [removing, setRemoving] = useState<ClassChildRow | null>(null);
  const { data, isLoading, isError, refetch } = useClassChildren(classId);
  const { data: myChildren = [] } = useChildren();
  const remove = useApiMutation(
    (childId: string) => endpoints.removeChildFromClass(classId, childId),
    [qk.classChildren(classId), qk.classDetail(classId), ...CHILD_KEYS],
  );

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !needle || `${r.firstName} ${r.lastName} ${r.parent.firstName} ${r.parent.lastName}`.toLowerCase().includes(needle));
  }, [data, q]);

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">Dzieci w klasie ({data?.length ?? 0})</h2>
        <div className="relative w-full sm:w-[260px]">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <Input
            aria-label="Szukaj dziecka lub rodzica"
            placeholder="Szukaj dziecka lub rodzica"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Dziecko</Th>
              <Th>Rodzic</Th>
              <Th>Data urodzenia</Th>
              <Th>Aktywne zbiórki</Th>
              <Th className="text-right">Zaległości</Th>
              <Th className="w-16">
                <span className="sr-only">Akcje</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const mine = myChildren.find((c) => c.id === r.childId);
              return (
                <tr key={r.childId}>
                  <Td>
                    <span className="flex items-center gap-2">
                      <Avatar text={initials(r.firstName, r.lastName)} src={r.avatarUrl} />
                      <span className="font-medium">{fullName(r)}</span>
                    </span>
                  </Td>
                  <Td className="text-muted">{fullName(r.parent)}</Td>
                  <Td className="text-muted">{r.birthDate ? formatDateNumeric(r.birthDate) : '—'}</Td>
                  <Td>
                    {r.paidFundraisers} z {r.activeFundraisers}
                  </Td>
                  <Td className={cn('text-right font-semibold', r.amountDue > 0 && 'text-danger')}>{formatPLN(r.amountDue)}</Td>
                  <Td>
                    <span className="flex justify-end gap-1">
                      {mine && (
                        <button
                          type="button"
                          aria-label={`Edytuj: ${r.firstName}`}
                          onClick={() => setEditing(mine)}
                          className="rounded-[6px] p-1 text-muted hover:bg-raised hover:text-fg"
                        >
                          <Pencil className="size-4" />
                        </button>
                      )}
                      {isTreasurer && (
                        <button
                          type="button"
                          aria-label={`Wypisz: ${r.firstName}`}
                          onClick={() => setRemoving(r)}
                          className="rounded-[6px] p-1 text-danger hover:bg-danger-soft"
                        >
                          <LogOut className="size-4" />
                        </button>
                      )}
                    </span>
                  </Td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <Td colSpan={6} className="py-6 text-center text-muted">
                  Nikogo nie znaleziono
                </Td>
              </tr>
            )}
          </tbody>
        </Table>
      )}
      <ChildFormModal open={!!editing} child={editing} onClose={() => setEditing(null)} />
      <Modal open={!!removing} onClose={() => setRemoving(null)} title="Wypisać dziecko z klasy?">
        <p className="mb-5 text-sm text-muted">{removing && fullName(removing)} przestanie być widoczne w klasie. Historia wpłat zostaje zachowana.</p>
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            Anuluj
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={async () => {
              try {
                await remove.mutateAsync(removing!.childId);
                toast.success(`Wypisano: ${removing!.firstName}`);
                setRemoving(null);
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            Wypisz
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

export function ClassPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { select, classes } = useSelectedClass();
  const { data: cls, isLoading, isError, error, refetch } = useClassDetail(id);
  const regenerate = useApiMutation(() => endpoints.regenerateCode(id), [qk.classDetail(id)]);

  // Opened via a link (e.g. /classes/<1A>) → the top-bar selector shows the same class.
  // Runs only when the URL changes, so it never fights the selector (which navigates itself).
  const isKnownClass = classes.some((c) => c.id === id);
  useEffect(() => {
    if (isKnownClass) select(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isKnownClass]);

  if (isLoading) return <Spinner />;
  if (isError) return error instanceof ApiError && error.status === 404 ? <EmptyState title="Nie znaleziono klasy" /> : <ErrorState onRetry={refetch} />;
  const c = cls!;

  return (
    <>
      <PageHeader
        title={`Klasa ${c.name}`}
        subtitle={`${c.schoolName} · rok szkolny ${c.schoolYear} · Skarbnik: ${fullName(c.treasurer)}`}
        actions={
          <>
            <ButtonLink to={`/reports?type=class&id=${c.id}`} variant="outline" icon={<FileText className="size-4" />}>
              Raport klasy
            </ButtonLink>
            {c.isTreasurer && (
              <ButtonLink to="/fundraisers/new" onClick={() => select(c.id)} icon={<Plus className="size-4" />}>
                Nowa zbiórka
              </ButtonLink>
            )}
          </>
        }
      />

      {c.isTreasurer && c.inviteCode ? (
        <div className="grid gap-4 lg:grid-cols-[480px_1fr]">
          <AccentCard className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold">Kod dostępu do klasy</p>
            <div className="flex items-center gap-3">
              <p className="font-mono text-[36px] font-medium tracking-wide" data-testid="class-code">
                {c.inviteCode.code}
              </p>
              <button
                type="button"
                aria-label="Kopiuj kod"
                onClick={() =>
                  navigator.clipboard?.writeText(c.inviteCode!.code).then(
                    () => toast.success('Skopiowano kod'),
                    () => undefined,
                  )
                }
              >
                <Copy className="size-5" />
              </button>
            </div>
            <p className="text-[13px]">
              Przekaż kod rodzicom, np. na zebraniu.
              {c.inviteCode.expiresAt ? ` Ważny do ${formatDateLong(c.inviteCode.expiresAt).replace(/ \d{4}$/, '')}.` : ''} Każde dziecko potwierdzasz poniżej.
            </p>
            <Button
              variant="dark"
              size="sm"
              className="mt-1 w-fit"
              icon={<RefreshCw className="size-4" />}
              loading={regenerate.isPending}
              onClick={async () => {
                try {
                  await regenerate.mutateAsync(undefined);
                  toast.success('Wygenerowano nowy kod — stary przestał działać');
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              Wygeneruj nowy kod
            </Button>
          </AccentCard>
          <PendingRequests classId={c.id} />
        </div>
      ) : (
        <Card className="flex flex-wrap items-center gap-3">
          <Avatar text={initials(c.treasurer.firstName, c.treasurer.lastName)} />
          <div className="flex-1">
            <p className="text-sm font-semibold">Skarbnik klasy: {fullName(c.treasurer)}</p>
            <p className="text-[13px] text-muted">
              W klasie jest {c.childrenCount} {plural(c.childrenCount, ['dziecko', 'dzieci', 'dzieci'])}. Pytania o zbiórki zadawaj na czacie klasy.
            </p>
          </div>
          <ButtonLink to="/chat" variant="outline">
            Czat klasy
          </ButtonLink>
        </Card>
      )}

      <ChildrenTable classId={c.id} isTreasurer={c.isTreasurer} />
    </>
  );
}
