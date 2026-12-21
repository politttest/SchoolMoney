/**
 * API CONTRACT — response shapes returned by the backend.
 * The client is built against these types and the MSW mocks in client/src/mocks implement them.
 * Backend: return EXACTLY these shapes. Conventions:
 *  - ids are strings (uuid in the DB)
 *  - money: integer grosze (number) — convert Prisma BigInt with Number()
 *  - dates: "YYYY-MM-DD" for calendar dates, ISO 8601 strings for timestamps
 *  - errors: ApiErrorBody with a proper HTTP status
 */

export type Role = 'PARENT' | 'ADMIN';

// ───────────── errors ─────────────

export type ApiErrorCode =
  | 'VALIDATION_ERROR' // 400, fieldErrors filled from zod issues
  | 'UNAUTHORIZED' // 401, missing/invalid token or bad credentials
  | 'FORBIDDEN' // 403, e.g. not the treasurer of this class
  | 'ACCOUNT_BLOCKED' // 403, user blocked by admin
  | 'NOT_FOUND' // 404
  | 'CONFLICT' // 409, e.g. e-mail already taken, child already in class
  | 'INSUFFICIENT_FUNDS' // 422, not enough money on the source account
  | 'FUNDRAISER_CLOSED' // 422, operation on closed/blocked fundraiser
  | 'INVALID_CLASS_CODE' // 422, code unknown/expired/inactive
  | 'NO_BANK_ACCOUNT' // 422, user must set external IBAN first
  | 'INTERNAL_ERROR'; // 500, unexpected server error (details only in server logs)

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string; // human readable, Polish, shown in the UI
    fieldErrors?: Record<string, string>; // field name -> message
  };
}

// ───────────── auth / me ─────────────

export interface CurrentUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: Role;
  /** internal SchoolMoney wallet ("Portfel") */
  wallet: { accountNumber: string; balance: number };
  /** user's external bank account (IBAN) used for payments and payouts */
  externalIban: string | null;
  /** classes where this user is the treasurer (Skarbnik) */
  treasurerOfClassIds: string[];
}

export interface AuthResponse {
  token: string;
  user: CurrentUser;
}

// ───────────── classes ─────────────

export interface ClassSummary {
  id: string;
  name: string; // "3B"
  schoolName: string;
  isTreasurer: boolean;
}

export interface ClassDetail extends ClassSummary {
  schoolYear: string;
  treasurer: { id: string; firstName: string; lastName: string };
  childrenCount: number; // ACTIVE enrollments
  /** only for the treasurer, null otherwise */
  inviteCode: { code: string; expiresAt: string | null } | null;
}

export interface ClassChildRow {
  childId: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  avatarUrl: string | null;
  parent: { id: string; firstName: string; lastName: string };
  /** active fundraisers fully paid / all active fundraisers of the class */
  paidFundraisers: number;
  activeFundraisers: number;
  /** sum still due for active fundraisers (grosze) */
  amountDue: number;
}

export interface PendingEnrollment {
  enrollmentId: string;
  child: { id: string; firstName: string; lastName: string };
  parent: { id: string; firstName: string; lastName: string };
  requestedAt: string;
}

// ───────────── children ─────────────

export interface ChildDto {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  avatarUrl: string | null;
  /** current class (ACTIVE or PENDING enrollment), null if not assigned */
  class: { id: string; name: string; schoolName: string; isTreasurer: boolean } | null;
  enrollmentStatus: 'PENDING' | 'ACTIVE' | null;
  activeFundraisers: number;
  amountDue: number;
}

// ───────────── fundraisers ─────────────

export type FundraiserStatus = 'ACTIVE' | 'CLOSED' | 'CANCELLED';
export type ChildPaymentStatus = 'PAID' | 'PARTIAL' | 'UNPAID';

export interface FundraiserSummary {
  id: string;
  title: string;
  logoUrl: string | null;
  classId: string;
  className: string;
  amountPerChild: number;
  startDate: string;
  endDate: string;
  status: FundraiserStatus;
  isBlocked: boolean;
  paidCount: number; // children fully paid
  partialCount: number;
  totalCount: number; // participating children
  /** the current user's children taking part in this fundraiser */
  myChildren: { childId: string; firstName: string; paid: number; remaining: number; status: ChildPaymentStatus }[];
}

export interface FundraiserParticipant {
  childId: string;
  firstName: string;
  lastName: string;
  paid: number;
  status: ChildPaymentStatus;
  isMine: boolean;
}

export interface InvoiceDto {
  id: string;
  title: string;
  amount: number;
  issueDate: string;
  fileUrl: string;
  createdAt: string;
}

export interface FundraiserDetail extends Omit<FundraiserSummary, 'myChildren'> {
  goal: string;
  description: string | null;
  allowPartialPayments: boolean;
  author: { id: string; firstName: string; lastName: string };
  /** true when the current user is the author/treasurer — can edit, withdraw, deposit, close */
  canManage: boolean;
  accountNumber: string;
  balance: number; // current fundraiser account balance
  goalTotal: number; // amountPerChild * totalCount
  totalPaidIn: number; // contributions minus contribution withdrawals/refunds
  totalWithdrawn: number; // treasurer withdrawals minus deposits
  missing: number; // goalTotal - totalPaidIn
  participants: FundraiserParticipant[];
  invoices: InvoiceDto[];
  myChildren: FundraiserSummary['myChildren'];
}

export type TransactionType =
  'TOP_UP' | 'CONTRIBUTION' | 'CONTRIBUTION_WITHDRAWAL' | 'TREASURER_WITHDRAWAL' | 'TREASURER_DEPOSIT' | 'REFUND' | 'EXTERNAL_PAYOUT';

/** GET /api/fundraisers/:id/transactions?kind=payments|withdrawals|refunds */
export interface FundraiserTransactionRow {
  id: string;
  type: TransactionType;
  child: { id: string; firstName: string; lastName: string } | null;
  person: { id: string; firstName: string; lastName: string };
  title: string | null;
  createdAt: string;
  amount: number; // always positive
  /** for payments: child's status AFTER all payments so far */
  childStatus: ChildPaymentStatus | null;
}

// ───────────── wallet ─────────────

export interface WalletDto {
  accountNumber: string;
  balance: number;
  externalIban: string | null;
  /** sum of REFUND transactions received in the current month */
  refundsThisMonth: number;
}

export interface WalletTransactionRow {
  id: string;
  type: TransactionType;
  title: string; // "Zwrot: kino", "Wpłata: teatr lalek"
  subtitle: string | null; // "Za Zosię, z rachunku •••• 4821"
  createdAt: string;
  /** signed from the user's perspective: + incoming, − outgoing */
  amount: number;
}

// ───────────── dashboard ─────────────

export interface DashboardDto {
  amountDue: number;
  dueFundraisers: number;
  nearestDeadline: string | null;
  paidThisYear: number;
  paidFundraisersThisYear: number;
  childrenCount: number;
  walletBalance: number;
  lastRefundTitle: string | null;
  recentOperations: WalletTransactionRow[]; // max 5
}

/** POST /api/fundraisers/:id/payments and POST /api/payments/pay-all */
export interface PaymentResult {
  paidAmount: number;
  fromWallet: number;
  fromBank: number;
  walletBalance: number;
}

// ───────────── reports ─────────────

export interface ReportDto {
  title: string; // "Raport zbiórki: Spektakl w teatrze lalek"
  subtitle: string; // "Klasa 3B · wygenerowano 23 listopada 2026"
  generatedAt: string;
  summary: { paidIn: number; withdrawn: number; balance: number; missing: number };
  rows: { id: string; date: string; operation: string; person: string; amount: number }[];
}

// ───────────── chat ─────────────

export type ConversationType = 'CLASS_GROUP' | 'DIRECT' | 'ADMIN_TREASURER';

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string; // "Klasa 3B" or the other person's name
  subtitle: string; // "Skarbnik i 23 rodziców"
  lastMessage: { content: string; senderName: string; createdAt: string } | null;
  unreadCount: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  sender: { id: string; firstName: string; lastName: string };
  content: string;
  createdAt: string;
  isMine: boolean;
}

export interface ChatContact {
  userId: string;
  firstName: string;
  lastName: string;
  subtitle: string; // "Rodzic · Klasa 3B"
}

// ───────────── uploads ─────────────

/** POST /api/uploads (multipart/form-data, field "file") */
export interface UploadResult {
  url: string;
}

// ───────────── admin ─────────────

export interface AdminStats {
  totalFunds: number; // sum of all PARENT + FUNDRAISER balances
  users: number;
  treasurers: number;
  activeFundraisers: number;
}

export interface AdminUserRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  isTreasurer: boolean;
  classNames: string[];
  isBlocked: boolean;
}

export interface AdminFundraiserRow {
  id: string;
  title: string;
  className: string;
  treasurerName: string;
  balance: number;
  status: FundraiserStatus;
  isBlocked: boolean;
}

export interface AdminAlert {
  id: string;
  title: string; // "Zbiórka „Kiermasz” · 2C"
  description: string; // "Wypłata bez faktury"
  targetType: 'USER' | 'FUNDRAISER';
  targetId: string;
}
