import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FileText, MessageSquare, Search } from 'lucide-react';
import { blockSchema } from '@schoolmoney/shared';
import { errorMessage } from '../../api/client';
import { endpoints } from '../../api/endpoints';
import { ADMIN_KEYS, useAdminAlerts, useAdminFundraisers, useAdminStats, useAdminUsers, useApiMutation, useConversations } from '../../api/hooks';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { Avatar, Badge, ErrorState, Spinner } from '../../components/ui/feedback';
import { Field, Input, Textarea } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { TextTabs } from '../../components/ui/Tabs';
import { Table, Td, Th } from '../../components/ui/Table';
import { useToast } from '../../components/ui/Toast';
import { formatPLN, initials } from '../../lib/format';

type Tab = 'users' | 'treasurers' | 'fundraisers';
type BlockTarget = { kind: 'user' | 'fundraiser'; id: string; name: string; blocked: boolean };

function BlockModal({ target, onClose }: { target: BlockTarget | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const mutation = useApiMutation(async (t: BlockTarget) => {
    if (t.kind === 'user') return t.blocked ? endpoints.adminUnblockUser(t.id) : endpoints.adminBlockUser(t.id, { reason: reason || undefined });
    return t.blocked ? endpoints.adminUnblockFundraiser(t.id) : endpoints.adminBlockFundraiser(t.id, { reason: reason || undefined });
  }, ADMIN_KEYS);
  if (!target) return null;
  const blocking = !target.blocked;
  return (
    <Modal open onClose={onClose} title={blocking ? 'Zablokować?' : 'Odblokować?'} subtitle={target.name}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {target.kind === 'user'
            ? blocking
              ? 'Użytkownik nie będzie mógł się zalogować ani wykonywać operacji.'
              : 'Użytkownik odzyska dostęp do konta.'
            : blocking
              ? 'Wpłaty i wypłaty w zbiórce zostaną wstrzymane.'
              : 'Zbiórka znów będzie przyjmować wpłaty.'}
        </p>
        {blocking && (
          <Field label="Powód (opcjonalnie)" error={error}>
            {(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Anuluj
          </Button>
          <Button
            variant={blocking ? 'danger' : 'primary'}
            loading={mutation.isPending}
            onClick={async () => {
              const v = blockSchema.safeParse({ reason: reason || undefined });
              if (!v.success) return setError(v.error.issues[0].message);
              try {
                await mutation.mutateAsync(target);
                toast.success(blocking ? `Zablokowano: ${target.name}` : `Odblokowano: ${target.name}`);
                onClose();
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            {blocking ? 'Zablokuj' : 'Odblokuj'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function UsersTable({ q, treasurersOnly, onToggle }: { q: string; treasurersOnly: boolean; onToggle: (t: BlockTarget) => void }) {
  const { data, isLoading, isError, refetch } = useAdminUsers(q, treasurersOnly);
  if (isLoading) return <Spinner />;
  if (isError) return <ErrorState onRetry={refetch} />;
  return (
    <Table>
      <thead>
        <tr>
          <Th>Użytkownik</Th>
          <Th>Rola</Th>
          <Th>Klasa</Th>
          <Th>Status</Th>
          <Th>
            <span className="sr-only">Akcje</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {data!.map((u) => (
          <tr key={u.id}>
            <Td>
              <span className="flex items-center gap-2.5">
                <Avatar text={initials(u.firstName, u.lastName)} />
                <span>
                  <span className="block font-medium">
                    {u.firstName} {u.lastName}
                  </span>
                  <span className="block text-xs text-muted">{u.email}</span>
                </span>
              </span>
            </Td>
            <Td className="text-muted">{u.isTreasurer ? 'Skarbnik' : 'Rodzic'}</Td>
            <Td className="text-muted">{u.classNames.join(', ') || '—'}</Td>
            <Td>{u.isBlocked ? <Badge tone="danger">Zablokowany</Badge> : <Badge tone="success">Aktywny</Badge>}</Td>
            <Td className="text-right">
              <Button
                size="sm"
                variant={u.isBlocked ? 'soft' : 'danger'}
                onClick={() => onToggle({ kind: 'user', id: u.id, name: `${u.firstName} ${u.lastName}`, blocked: u.isBlocked })}
              >
                {u.isBlocked ? 'Odblokuj' : 'Zablokuj'}
              </Button>
            </Td>
          </tr>
        ))}
        {data!.length === 0 && (
          <tr>
            <Td colSpan={5} className="py-6 text-center text-muted">
              Brak wyników
            </Td>
          </tr>
        )}
      </tbody>
    </Table>
  );
}

function FundraisersTable({ q, onToggle }: { q: string; onToggle: (t: BlockTarget) => void }) {
  const { data, isLoading, isError, refetch } = useAdminFundraisers(q);
  if (isLoading) return <Spinner />;
  if (isError) return <ErrorState onRetry={refetch} />;
  return (
    <Table>
      <thead>
        <tr>
          <Th>Zbiórka</Th>
          <Th>Klasa</Th>
          <Th>Skarbnik</Th>
          <Th className="text-right">Saldo</Th>
          <Th className="pl-3">Status</Th>
          <Th>
            <span className="sr-only">Akcje</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {data!.map((f) => (
          <tr key={f.id}>
            <Td className="font-medium">{f.title}</Td>
            <Td className="text-muted">{f.className}</Td>
            <Td className="text-muted">{f.treasurerName}</Td>
            <Td className="text-right font-semibold">{formatPLN(f.balance)}</Td>
            <Td className="pl-3">
              {f.isBlocked ? (
                <Badge tone="danger">Zablokowana</Badge>
              ) : f.status === 'ACTIVE' ? (
                <Badge tone="success">Aktywna</Badge>
              ) : (
                <Badge>Zamknięta</Badge>
              )}
            </Td>
            <Td className="text-right">
              <Button
                size="sm"
                variant={f.isBlocked ? 'soft' : 'danger'}
                onClick={() => onToggle({ kind: 'fundraiser', id: f.id, name: f.title, blocked: f.isBlocked })}
              >
                {f.isBlocked ? 'Odblokuj' : 'Zablokuj'}
              </Button>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

const pathToTab = (path: string): Tab => (path.endsWith('/treasurers') ? 'treasurers' : path.endsWith('/fundraisers') ? 'fundraisers' : 'users');

/** Figma 11 "Panel Administratora". /admin, /admin/users, /admin/treasurers, /admin/fundraisers. */
export function AdminPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = pathToTab(location.pathname);
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<BlockTarget | null>(null);
  const stats = useAdminStats();
  const alerts = useAdminAlerts();
  const conversations = useConversations();
  const unread = (conversations.data ?? []).filter((c) => c.unreadCount > 0);

  return (
    <>
      <PageHeader
        title="Panel Administratora"
        subtitle="Użytkownicy, skarbnicy i zbiórki w całym systemie"
        actions={
          <ButtonLink to="/admin/reports" icon={<FileText className="size-4" />}>
            Generuj raport
          </ButtonLink>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard accent label="Środki w systemie" value={stats.data ? formatPLN(stats.data.totalFunds, { decimals: false }) : '…'} />
        <StatCard label="Użytkownicy" value={stats.data?.users.toLocaleString('pl-PL') ?? '…'} />
        <StatCard label="Skarbnicy" value={stats.data?.treasurers ?? '…'} />
        <StatCard label="Aktywne zbiórki" value={stats.data?.activeFundraisers ?? '…'} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TextTabs
              label="Zakres danych"
              value={tab}
              onChange={(t) => (setQ(''), navigate(`/admin/${t}`))}
              options={[
                { value: 'users', label: 'Użytkownicy' },
                { value: 'treasurers', label: 'Skarbnicy' },
                { value: 'fundraisers', label: 'Zbiórki' },
              ]}
            />
            <div className="relative w-full sm:w-[220px]">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <Input aria-label="Szukaj" placeholder="Szukaj" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
            </div>
          </div>
          {tab === 'fundraisers' ? (
            <FundraisersTable q={q} onToggle={setTarget} />
          ) : (
            <UsersTable q={q} treasurersOnly={tab === 'treasurers'} onToggle={setTarget} />
          )}
        </Card>

        <aside className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">Skarbnicy piszą</h2>
              {unread.length > 0 && <Badge>{unread.length} nowe</Badge>}
            </div>
            {(conversations.data ?? []).slice(0, 3).map((c) => (
              <Link key={c.id} to={`/admin/contact/${c.id}`} className="flex items-center gap-3 rounded-[8px] hover:bg-raised">
                <Avatar
                  text={c.title
                    .split(' ')
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">
                    {c.title} · {c.subtitle.replace('Skarbnik · ', '')}
                  </span>
                  <span className="block truncate text-[13px] text-muted">{c.lastMessage?.content ?? 'Brak wiadomości'}</span>
                </span>
              </Link>
            ))}
            <ButtonLink to="/admin/contact" variant="soft" icon={<MessageSquare className="size-4" />}>
              Otwórz kontakt
            </ButtonLink>
          </Card>
          <Card className="flex flex-col gap-2">
            <h2 className="font-display text-xl font-bold">Do sprawdzenia</h2>
            {alerts.data?.length === 0 && <p className="text-sm text-muted">Wszystko w porządku</p>}
            {alerts.data?.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => navigate(a.targetType === 'USER' ? '/admin/users' : '/admin/fundraisers')}
                className="rounded-[10px] bg-danger-soft px-3 py-2.5 text-left"
              >
                <span className="block text-sm font-semibold">{a.title}</span>
                <span className="block text-[13px] text-danger">{a.description}</span>
              </button>
            ))}
          </Card>
        </aside>
      </div>
      <BlockModal key={target?.id} target={target} onClose={() => setTarget(null)} />
    </>
  );
}
