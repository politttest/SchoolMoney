/**
 * Read-side logic of the mock backend: how every DTO is computed from the tables.
 * The real backend should compute the same numbers (see docs/BUSINESS_RULES.md).
 */
import type {
  ChildDto,
  ChildPaymentStatus,
  ClassDetail,
  ClassSummary,
  CurrentUser,
  FundraiserDetail,
  FundraiserParticipant,
  FundraiserSummary,
  WalletTransactionRow,
} from '@schoolmoney/shared';
import { ibanLast4 } from '@schoolmoney/shared';
import { db, type MChild, type MFundraiser, type MTransaction, type MUser } from './db';

export const userById = (id: string) => db.users.find((u) => u.id === id);
export const childById = (id: string) => db.children.find((c) => c.id === id);
export const classById = (id: string) => db.classes.find((c) => c.id === id);
export const fundraiserById = (id: string) => db.fundraisers.find((f) => f.id === id);
export const person = (u: MUser) => ({ id: u.id, firstName: u.firstName, lastName: u.lastName });

export function balanceOf(accountId: string): number {
  let sum = 0;
  for (const t of db.transactions) {
    if (t.toAccountId === accountId) sum += t.amount;
    if (t.fromAccountId === accountId) sum -= t.amount;
  }
  return sum;
}

export function activeEnrollment(childId: string) {
  return db.enrollments.find((e) => e.childId === childId && e.status !== 'REMOVED');
}

export const classChildIds = (classId: string) => db.enrollments.filter((e) => e.classId === classId && e.status === 'ACTIVE').map((e) => e.childId);

/** Paid for a child in a fundraiser = contributions − contribution withdrawals (refunds at close are not subtracted). */
export function paidFor(fundraiserId: string, childId: string): number {
  let sum = 0;
  for (const t of db.transactions) {
    if (t.fundraiserId !== fundraiserId || t.childId !== childId) continue;
    if (t.type === 'CONTRIBUTION') sum += t.amount;
    if (t.type === 'CONTRIBUTION_WITHDRAWAL') sum -= t.amount;
  }
  return sum;
}

export function statusFor(paid: number, amount: number): ChildPaymentStatus {
  if (paid >= amount) return 'PAID';
  return paid > 0 ? 'PARTIAL' : 'UNPAID';
}

export function isTreasurer(userId: string, classId: string) {
  return classById(classId)?.treasurerId === userId;
}

/** Classes visible to a user: where they are the treasurer or have an ACTIVE child. */
export function userClassIds(userId: string): string[] {
  const ids = new Set(db.classes.filter((c) => c.treasurerId === userId).map((c) => c.id));
  for (const child of db.children.filter((c) => c.parentId === userId)) {
    const e = db.enrollments.find((x) => x.childId === child.id && x.status === 'ACTIVE');
    if (e) ids.add(e.classId);
  }
  return [...ids];
}

export function toCurrentUser(u: MUser): CurrentUser {
  const wallet = db.accounts.find((a) => a.id === u.walletAccountId)!;
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    avatarUrl: null,
    role: u.role,
    wallet: { accountNumber: wallet.number, balance: balanceOf(wallet.id) },
    externalIban: u.externalIban,
    treasurerOfClassIds: db.classes.filter((c) => c.treasurerId === u.id).map((c) => c.id),
  };
}

export function toClassSummary(classId: string, viewerId: string): ClassSummary {
  const c = classById(classId)!;
  return { id: c.id, name: c.name, schoolName: c.schoolName, isTreasurer: c.treasurerId === viewerId };
}

export function toClassDetail(classId: string, viewerId: string): ClassDetail {
  const c = classById(classId)!;
  const t = userById(c.treasurerId)!;
  const treasurer = c.treasurerId === viewerId;
  return {
    ...toClassSummary(classId, viewerId),
    schoolYear: c.schoolYear,
    treasurer: person(t),
    childrenCount: classChildIds(classId).length,
    inviteCode: treasurer ? { code: c.code, expiresAt: c.codeExpiresAt } : null,
  };
}

const activeFundraisersFor = (childId: string) => db.fundraisers.filter((f) => f.status === 'ACTIVE' && !f.isBlocked && f.participantIds.includes(childId));

export function amountDueFor(childId: string): number {
  return activeFundraisersFor(childId).reduce((sum, f) => sum + Math.max(0, f.amountPerChild - paidFor(f.id, childId)), 0);
}

export function toChildDto(child: MChild, viewerId: string): ChildDto {
  const e = activeEnrollment(child.id);
  const c = e ? classById(e.classId) : undefined;
  return {
    id: child.id,
    firstName: child.firstName,
    lastName: child.lastName,
    birthDate: child.birthDate,
    avatarUrl: child.avatarUrl ?? null,
    class: c ? { id: c.id, name: c.name, schoolName: c.schoolName, isTreasurer: c.treasurerId === viewerId } : null,
    enrollmentStatus: e ? (e.status as 'PENDING' | 'ACTIVE') : null,
    activeFundraisers: activeFundraisersFor(child.id).length,
    amountDue: amountDueFor(child.id),
  };
}

export function participants(f: MFundraiser, viewerId: string): FundraiserParticipant[] {
  return f.participantIds.map((id) => {
    const child = childById(id)!;
    const paid = paidFor(f.id, id);
    return {
      childId: id,
      firstName: child.firstName,
      lastName: child.lastName,
      paid,
      status: statusFor(paid, f.amountPerChild),
      isMine: child.parentId === viewerId,
    };
  });
}

export function toFundraiserSummary(f: MFundraiser, viewerId: string): FundraiserSummary {
  const parts = participants(f, viewerId);
  return {
    id: f.id,
    title: f.title,
    logoUrl: f.logoUrl,
    classId: f.classId,
    className: classById(f.classId)!.name,
    amountPerChild: f.amountPerChild,
    startDate: f.startDate,
    endDate: f.endDate,
    status: f.status,
    isBlocked: f.isBlocked,
    paidCount: parts.filter((p) => p.status === 'PAID').length,
    partialCount: parts.filter((p) => p.status === 'PARTIAL').length,
    totalCount: parts.length,
    myChildren: parts
      .filter((p) => p.isMine)
      .map((p) => ({ childId: p.childId, firstName: p.firstName, paid: p.paid, remaining: Math.max(0, f.amountPerChild - p.paid), status: p.status })),
  };
}

export function fundraiserTotals(f: MFundraiser) {
  let paidIn = 0;
  let withdrawn = 0;
  for (const t of db.transactions) {
    if (t.fundraiserId !== f.id) continue;
    if (t.type === 'CONTRIBUTION') paidIn += t.amount;
    if (t.type === 'CONTRIBUTION_WITHDRAWAL') paidIn -= t.amount;
    if (t.type === 'TREASURER_WITHDRAWAL') withdrawn += t.amount;
    if (t.type === 'TREASURER_DEPOSIT') withdrawn -= t.amount;
  }
  return { paidIn, withdrawn };
}

export function toFundraiserDetail(f: MFundraiser, viewerId: string): FundraiserDetail {
  const summary = toFundraiserSummary(f, viewerId);
  const { paidIn, withdrawn } = fundraiserTotals(f);
  const goalTotal = f.amountPerChild * f.participantIds.length;
  return {
    ...summary,
    goal: f.goal,
    description: f.description,
    allowPartialPayments: f.allowPartialPayments,
    author: person(userById(f.authorId)!),
    canManage: f.authorId === viewerId,
    accountNumber: db.accounts.find((a) => a.id === f.accountId)!.number,
    balance: balanceOf(f.accountId),
    goalTotal,
    totalPaidIn: paidIn,
    totalWithdrawn: withdrawn,
    missing: Math.max(0, goalTotal - paidIn),
    participants: participants(f, viewerId),
    invoices: db.invoices
      .filter((i) => i.fundraiserId === f.id)
      .map(({ id, title, amount, issueDate, fileUrl, createdAt }) => ({ id, title, amount, issueDate, fileUrl, createdAt })),
  };
}

/** Visible fundraisers: of the user's classes (treasurer or parent of an active child). */
export function visibleFundraisers(userId: string): MFundraiser[] {
  const classIds = new Set(userClassIds(userId));
  return db.fundraisers.filter((f) => classIds.has(f.classId));
}

export function walletRow(t: MTransaction, user: MUser): WalletTransactionRow {
  const incoming = t.toAccountId === user.walletAccountId;
  const f = t.fundraiserId ? fundraiserById(t.fundraiserId) : undefined;
  const child = t.childId ? childById(t.childId) : undefined;
  const cls = f ? classById(f.classId) : undefined;
  const bank = user.externalIban ? ` •••• ${ibanLast4(user.externalIban)}` : '';
  const map: Record<MTransaction['type'], [string, string | null]> = {
    TOP_UP: ['Doładowanie Portfela', `Z rachunku${bank}`],
    CONTRIBUTION: [`Wpłata: ${f?.title ?? ''}`, child ? `Za: ${child.firstName}` : null],
    CONTRIBUTION_WITHDRAWAL: [`Wycofanie wpłaty: ${f?.title ?? ''}`, child ? `Za: ${child.firstName}` : null],
    TREASURER_WITHDRAWAL: [`Wypłata ze zbiórki: ${f?.title ?? ''}`, t.title],
    TREASURER_DEPOSIT: [`Zwrot na zbiórkę: ${f?.title ?? ''}`, t.title],
    REFUND: [`Zwrot: ${f?.title.toLowerCase() ?? ''}`, cls ? `Zamknięcie zbiórki, klasa ${cls.name}` : null],
    EXTERNAL_PAYOUT: ['Przelew zewnętrzny', t.externalIban ? `Na rachunek •••• ${ibanLast4(t.externalIban)}` : null],
  };
  const [title, subtitle] = map[t.type];
  return { id: t.id, type: t.type, title, subtitle, createdAt: t.createdAt, amount: incoming ? t.amount : -t.amount };
}

export function walletRows(user: MUser): WalletTransactionRow[] {
  return db.transactions
    .filter((t) => t.toAccountId === user.walletAccountId || t.fromAccountId === user.walletAccountId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((t) => walletRow(t, user));
}
