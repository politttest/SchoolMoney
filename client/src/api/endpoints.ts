/**
 * Every backend endpoint used by the frontend. This file + shared/src/api-types.ts
 * + shared/src/schemas/* form the API contract (documented in docs/API.md).
 */
import type {
  AdminAlert,
  AdminFundraiserRow,
  AdminStats,
  AdminUserRow,
  AuthResponse,
  BankAccountInput,
  BlockInput,
  ChatContact,
  ChatMessage,
  ChildDto,
  ChildInput,
  ClassChildRow,
  ClassDetail,
  ClassSummary,
  ConversationSummary,
  CreateClassInput,
  CreateFundraiserInput,
  CurrentUser,
  DashboardDto,
  DepositInput,
  FundraiserDetail,
  FundraiserSummary,
  FundraiserTransactionRow,
  InvoiceDto,
  InvoiceInput,
  JoinClassInput,
  LoginInput,
  MessageInput,
  PaymentInput,
  PaymentResult,
  PayoutInput,
  PendingEnrollment,
  ProfileInput,
  RegisterInput,
  ReportDto,
  ReportQuery,
  ReportType,
  TopUpInput,
  UpdateFundraiserInput,
  UploadResult,
  WalletDto,
  WalletTransactionRow,
  WithdrawInput,
} from '@schoolmoney/shared';
import { api } from './client';

export type TransactionKind = 'payments' | 'withdrawals' | 'refunds';

export const endpoints = {
  // auth & profile
  login: (body: LoginInput) => api<AuthResponse>('/auth/login', { method: 'POST', body }),
  register: (body: RegisterInput) => api<AuthResponse>('/auth/register', { method: 'POST', body }),
  me: () => api<CurrentUser>('/auth/me'),
  updateProfile: (body: ProfileInput) => api<CurrentUser>('/me', { method: 'PATCH', body }),
  setBankAccount: (body: BankAccountInput) => api<CurrentUser>('/me/bank-account', { method: 'PUT', body }),

  // dashboard
  dashboard: () => api<DashboardDto>('/dashboard'),
  payAll: () => api<PaymentResult>('/payments/pay-all', { method: 'POST' }),

  // children
  children: () => api<ChildDto[]>('/children'),
  createChild: (body: ChildInput) => api<ChildDto>('/children', { method: 'POST', body }),
  updateChild: (id: string, body: ChildInput) => api<ChildDto>(`/children/${id}`, { method: 'PATCH', body }),
  deleteChild: (id: string) => api<void>(`/children/${id}`, { method: 'DELETE' }),
  joinClass: (childId: string, body: JoinClassInput) => api<ChildDto>(`/children/${childId}/join-class`, { method: 'POST', body }),
  leaveClass: (childId: string) => api<ChildDto>(`/children/${childId}/leave-class`, { method: 'POST' }),

  // classes
  classes: () => api<ClassSummary[]>('/classes'),
  createClass: (body: CreateClassInput) => api<ClassDetail>('/classes', { method: 'POST', body }),
  classDetail: (id: string) => api<ClassDetail>(`/classes/${id}`),
  classChildren: (id: string) => api<ClassChildRow[]>(`/classes/${id}/children`),
  pendingEnrollments: (id: string) => api<PendingEnrollment[]>(`/classes/${id}/pending`),
  approveEnrollment: (classId: string, enrollmentId: string) => api<void>(`/classes/${classId}/enrollments/${enrollmentId}/approve`, { method: 'POST' }),
  rejectEnrollment: (classId: string, enrollmentId: string) => api<void>(`/classes/${classId}/enrollments/${enrollmentId}/reject`, { method: 'POST' }),
  regenerateCode: (classId: string) => api<NonNullable<ClassDetail['inviteCode']>>(`/classes/${classId}/invite-code`, { method: 'POST' }),
  removeChildFromClass: (classId: string, childId: string) => api<void>(`/classes/${classId}/children/${childId}`, { method: 'DELETE' }),

  // fundraisers
  fundraisers: (classId?: string) => api<FundraiserSummary[]>('/fundraisers', { query: { classId } }),
  fundraiser: (id: string) => api<FundraiserDetail>(`/fundraisers/${id}`),
  createFundraiser: (body: CreateFundraiserInput) => api<FundraiserDetail>('/fundraisers', { method: 'POST', body }),
  updateFundraiser: (id: string, body: UpdateFundraiserInput) => api<FundraiserDetail>(`/fundraisers/${id}`, { method: 'PATCH', body }),
  closeFundraiser: (id: string) => api<FundraiserDetail>(`/fundraisers/${id}/close`, { method: 'POST' }),
  fundraiserTransactions: (id: string, kind: TransactionKind) => api<FundraiserTransactionRow[]>(`/fundraisers/${id}/transactions`, { query: { kind } }),
  pay: (fundraiserId: string, body: PaymentInput) => api<PaymentResult>(`/fundraisers/${fundraiserId}/payments`, { method: 'POST', body }),
  withdrawContribution: (fundraiserId: string, childId: string) => api<void>(`/fundraisers/${fundraiserId}/payments/${childId}/withdraw`, { method: 'POST' }),
  withdraw: (fundraiserId: string, body: WithdrawInput) => api<void>(`/fundraisers/${fundraiserId}/withdraw`, { method: 'POST', body }),
  deposit: (fundraiserId: string, body: DepositInput) => api<void>(`/fundraisers/${fundraiserId}/deposit`, { method: 'POST', body }),
  addInvoice: (fundraiserId: string, body: InvoiceInput) => api<InvoiceDto>(`/fundraisers/${fundraiserId}/invoices`, { method: 'POST', body }),

  // uploads (logo, invoices, avatars)
  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api<UploadResult>('/uploads', { method: 'POST', body: form });
  },

  // wallet
  wallet: () => api<WalletDto>('/wallet'),
  walletTransactions: () => api<WalletTransactionRow[]>('/wallet/transactions'),
  topUp: (body: TopUpInput) => api<WalletDto>('/wallet/top-up', { method: 'POST', body }),
  payout: (body: PayoutInput) => api<WalletDto>('/wallet/payout', { method: 'POST', body }),

  // reports
  report: (type: ReportType, id: string, query: ReportQuery) => api<ReportDto>(`/reports/${type}/${id}`, { query: { from: query.from, to: query.to } }),

  // chat
  conversations: () => api<ConversationSummary[]>('/conversations'),
  messages: (conversationId: string) => api<ChatMessage[]>(`/conversations/${conversationId}/messages`),
  sendMessage: (conversationId: string, body: MessageInput) => api<ChatMessage>(`/conversations/${conversationId}/messages`, { method: 'POST', body }),
  markRead: (conversationId: string) => api<void>(`/conversations/${conversationId}/read`, { method: 'POST' }),
  contacts: () => api<ChatContact[]>('/conversations/contacts'),
  startConversation: (userId: string) => api<ConversationSummary>('/conversations', { method: 'POST', body: { userId } }),

  // admin
  adminStats: () => api<AdminStats>('/admin/stats'),
  adminUsers: (q?: string, treasurersOnly?: boolean) => api<AdminUserRow[]>('/admin/users', { query: { q, treasurers: treasurersOnly ? 'true' : undefined } }),
  adminFundraisers: (q?: string) => api<AdminFundraiserRow[]>('/admin/fundraisers', { query: { q } }),
  adminAlerts: () => api<AdminAlert[]>('/admin/alerts'),
  adminBlockUser: (id: string, body: BlockInput) => api<void>(`/admin/users/${id}/block`, { method: 'POST', body }),
  adminUnblockUser: (id: string) => api<void>(`/admin/users/${id}/unblock`, { method: 'POST' }),
  adminBlockFundraiser: (id: string, body: BlockInput) => api<void>(`/admin/fundraisers/${id}/block`, { method: 'POST', body }),
  adminUnblockFundraiser: (id: string) => api<void>(`/admin/fundraisers/${id}/unblock`, { method: 'POST' }),
  adminReport: () => api<ReportDto>('/admin/report'),
};
