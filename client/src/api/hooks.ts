import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReportQuery, ReportType } from '@schoolmoney/shared';
import { endpoints, type TransactionKind } from './endpoints';

/** Query keys. Mutations invalidate by prefix, so the UI always shows fresh balances. */
export const qk = {
  me: ['me'] as const,
  dashboard: ['dashboard'] as const,
  children: ['children'] as const,
  classes: ['classes'] as const,
  classDetail: (id: string) => ['classes', id] as const,
  classChildren: (id: string) => ['classes', id, 'children'] as const,
  pending: (id: string) => ['classes', id, 'pending'] as const,
  fundraisers: (classId?: string) => ['fundraisers', 'list', classId ?? 'all'] as const,
  fundraiser: (id: string) => ['fundraisers', id] as const,
  fundraiserTx: (id: string, kind: TransactionKind) => ['fundraisers', id, 'tx', kind] as const,
  wallet: ['wallet'] as const,
  walletTx: ['wallet', 'tx'] as const,
  report: (type: ReportType, id: string, q: ReportQuery) => ['report', type, id, q] as const,
  conversations: ['conversations'] as const,
  messages: (id: string) => ['conversations', id, 'messages'] as const,
  contacts: ['contacts'] as const,
  admin: ['admin'] as const,
};

/** Everything that depends on money movement. */
const MONEY_KEYS = [qk.me, qk.dashboard, qk.children, qk.classes, ['fundraisers'], qk.wallet, ['report'], qk.admin];

function useInvalidate() {
  const qc = useQueryClient();
  return (keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

// ───── queries ─────
export const useDashboard = () => useQuery({ queryKey: qk.dashboard, queryFn: endpoints.dashboard });
export const useChildren = () => useQuery({ queryKey: qk.children, queryFn: endpoints.children });
export const useClasses = () => useQuery({ queryKey: qk.classes, queryFn: endpoints.classes });
export const useClassDetail = (id?: string) => useQuery({ queryKey: qk.classDetail(id ?? ''), queryFn: () => endpoints.classDetail(id!), enabled: !!id });
export const useClassChildren = (id?: string) => useQuery({ queryKey: qk.classChildren(id ?? ''), queryFn: () => endpoints.classChildren(id!), enabled: !!id });
export const usePendingEnrollments = (id?: string, enabled = true) =>
  useQuery({ queryKey: qk.pending(id ?? ''), queryFn: () => endpoints.pendingEnrollments(id!), enabled: !!id && enabled });
export const useFundraisers = (classId?: string) => useQuery({ queryKey: qk.fundraisers(classId), queryFn: () => endpoints.fundraisers(classId) });
export const useFundraiser = (id?: string) => useQuery({ queryKey: qk.fundraiser(id ?? ''), queryFn: () => endpoints.fundraiser(id!), enabled: !!id });
export const useFundraiserTransactions = (id: string, kind: TransactionKind) =>
  useQuery({ queryKey: qk.fundraiserTx(id, kind), queryFn: () => endpoints.fundraiserTransactions(id, kind) });
export const useWallet = () => useQuery({ queryKey: qk.wallet, queryFn: endpoints.wallet });
export const useWalletTransactions = () => useQuery({ queryKey: qk.walletTx, queryFn: endpoints.walletTransactions });
export const useReport = (type: ReportType, id: string | undefined, q: ReportQuery) =>
  useQuery({ queryKey: qk.report(type, id ?? '', q), queryFn: () => endpoints.report(type, id!, q), enabled: !!id });
/** Chat uses polling (every 4 s) instead of WebSockets — simple and enough for short messages. */
export const useConversations = () => useQuery({ queryKey: qk.conversations, queryFn: endpoints.conversations, refetchInterval: 4000 });
export const useMessages = (id?: string) =>
  useQuery({ queryKey: qk.messages(id ?? ''), queryFn: () => endpoints.messages(id!), enabled: !!id, refetchInterval: 4000 });
export const useContacts = (enabled: boolean) => useQuery({ queryKey: qk.contacts, queryFn: endpoints.contacts, enabled });
export const useAdminStats = () => useQuery({ queryKey: [...qk.admin, 'stats'], queryFn: endpoints.adminStats });
export const useAdminUsers = (q: string, treasurersOnly: boolean) =>
  useQuery({ queryKey: [...qk.admin, 'users', q, treasurersOnly], queryFn: () => endpoints.adminUsers(q || undefined, treasurersOnly) });
export const useAdminFundraisers = (q: string) =>
  useQuery({ queryKey: [...qk.admin, 'fundraisers', q], queryFn: () => endpoints.adminFundraisers(q || undefined) });
export const useAdminAlerts = () => useQuery({ queryKey: [...qk.admin, 'alerts'], queryFn: endpoints.adminAlerts });

// ───── mutations ─────
/** Generic mutation that invalidates the given keys on success. */
export function useApiMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, invalidate: readonly (readonly unknown[])[] = MONEY_KEYS) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: () => inv(invalidate) });
}

export const useMoneyMutation = <TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) => useApiMutation(fn, MONEY_KEYS);
export const CHILD_KEYS = [qk.children, qk.classes, qk.dashboard, ['fundraisers']] as const;
export const CHAT_KEYS = [qk.conversations] as const;
export const ADMIN_KEYS = [qk.admin, ['fundraisers']] as const;
