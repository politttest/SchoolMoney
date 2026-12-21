/**
 * MSW request handlers = an executable specification of the backend API.
 * Each handler validates input with the SAME shared zod schema the server must use,
 * enforces the same permissions and returns the exact DTO shape from shared/src/api-types.ts.
 */
import { http, HttpResponse, type DefaultBodyType } from 'msw';
import type { z } from 'zod';
import {
  bankAccountSchema,
  blockSchema,
  childSchema,
  createClassSchema,
  createFundraiserSchema,
  fundraiserDatesIssue,
  depositSchema,
  formatPLN,
  generateInternalAccountNumber,
  invoiceSchema,
  joinClassSchema,
  loginSchema,
  messageSchema,
  paymentSchema,
  payoutSchema,
  profileSchema,
  registerSchema,
  reportQuerySchema,
  startConversationSchema,
  topUpSchema,
  updateFundraiserSchema,
  withdrawSchema,
  type AdminAlert,
  type ApiErrorCode,
  type ChatMessage,
  type ClassChildRow,
  type ConversationSummary,
  type DashboardDto,
  type FundraiserTransactionRow,
  type PaymentResult,
  type ReportDto,
} from '@schoolmoney/shared';
import { db, EXTERNAL_ACCOUNT_ID, newId, persist, type MFundraiser, type MTransaction, type MUser } from './db';
import {
  activeEnrollment,
  amountDueFor,
  balanceOf,
  childById,
  classById,
  classChildIds,
  fundraiserById,
  fundraiserTotals,
  isTreasurer,
  paidFor,
  person,
  statusFor,
  toChildDto,
  toClassDetail,
  toClassSummary,
  toCurrentUser,
  toFundraiserDetail,
  toFundraiserSummary,
  userById,
  userClassIds,
  visibleFundraisers,
  walletRows,
} from './selectors';

const API = '*/api';

// ───────────── helpers ─────────────

function fail(status: number, code: ApiErrorCode, message: string, fieldErrors?: Record<string, string>): never {
  throw HttpResponse.json({ error: { code, message, ...(fieldErrors ? { fieldErrors } : {}) } }, { status });
}

async function body<S extends z.ZodTypeAny>(request: Request, schema: S): Promise<z.output<S>> {
  const raw = (await request.json().catch(() => ({}))) as DefaultBodyType;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || '_';
      fieldErrors[key] ??= issue.message;
    }
    fail(400, 'VALIDATION_ERROR', 'Popraw zaznaczone pola', fieldErrors);
  }
  return parsed.data;
}

function auth(request: Request): MUser {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  const user = token?.startsWith('mock-token-') ? userById(token.slice('mock-token-'.length)) : undefined;
  if (!user) fail(401, 'UNAUTHORIZED', 'Zaloguj się ponownie');
  if (user.isBlocked) fail(403, 'ACCOUNT_BLOCKED', 'Twoje konto zostało zablokowane przez administratora');
  return user;
}

function admin(request: Request): MUser {
  const user = auth(request);
  if (user.role !== 'ADMIN') fail(403, 'FORBIDDEN', 'Brak uprawnień administratora');
  return user;
}

function getFundraiser(id: string, user: MUser): MFundraiser {
  const f = fundraiserById(id);
  if (!f || (user.role !== 'ADMIN' && !userClassIds(user.id).includes(f.classId))) fail(404, 'NOT_FOUND', 'Nie znaleziono zbiórki');
  return f;
}

function requireManage(f: MFundraiser, user: MUser) {
  if (f.authorId !== user.id) fail(403, 'FORBIDDEN', 'Tylko autor zbiórki może to zrobić');
}

function requireOpen(f: MFundraiser) {
  if (f.isBlocked) fail(422, 'FUNDRAISER_CLOSED', 'Zbiórka jest zablokowana przez administratora');
  if (f.status !== 'ACTIVE') fail(422, 'FUNDRAISER_CLOSED', 'Zbiórka jest zamknięta');
}

function requireTreasurer(classId: string, user: MUser) {
  if (!classById(classId)) fail(404, 'NOT_FOUND', 'Nie znaleziono klasy');
  if (!isTreasurer(user.id, classId)) fail(403, 'FORBIDDEN', 'Tylko Skarbnik klasy może to zrobić');
}

function addTx(t: Omit<MTransaction, 'id' | 'createdAt' | 'externalIban' | 'title' | 'fundraiserId' | 'childId'> & Partial<MTransaction>): MTransaction {
  if (t.amount <= 0) fail(400, 'VALIDATION_ERROR', 'Kwota musi być większa od zera');
  if (t.fromAccountId !== EXTERNAL_ACCOUNT_ID && balanceOf(t.fromAccountId) < t.amount) fail(422, 'INSUFFICIENT_FUNDS', 'Niewystarczające środki na koncie');
  const full: MTransaction = { id: newId('tx'), createdAt: new Date().toISOString(), externalIban: null, title: null, fundraiserId: null, childId: null, ...t };
  db.transactions.push(full);
  return full;
}

/** Pays from wallet first, the rest is pulled from the user's external bank account (auto TOP_UP). */
function payFromWalletAndBank(user: MUser, f: MFundraiser, childId: string, amount: number): PaymentResult {
  const wallet = balanceOf(user.walletAccountId);
  const fromWallet = Math.min(wallet, amount);
  const fromBank = amount - fromWallet;
  if (fromBank > 0) {
    if (!user.externalIban) fail(422, 'NO_BANK_ACCOUNT', 'Brakuje środków w Portfelu. Dodaj rachunek bankowy w „Moje konto”.');
    addTx({
      type: 'TOP_UP',
      fromAccountId: EXTERNAL_ACCOUNT_ID,
      toAccountId: user.walletAccountId,
      amount: fromBank,
      initiatedById: user.id,
      title: 'Przelew z rachunku bankowego',
    });
  }
  addTx({ type: 'CONTRIBUTION', fromAccountId: user.walletAccountId, toAccountId: f.accountId, amount, fundraiserId: f.id, childId, initiatedById: user.id });
  return { paidAmount: amount, fromWallet, fromBank, walletBalance: balanceOf(user.walletAccountId) };
}

function validatePayment(f: MFundraiser, childId: string, amount: number) {
  if (!f.participantIds.includes(childId))
    fail(400, 'VALIDATION_ERROR', 'To dziecko nie uczestniczy w tej zbiórce', { childId: 'Wybierz dziecko z tej klasy' });
  const remaining = f.amountPerChild - paidFor(f.id, childId);
  if (remaining <= 0) fail(409, 'CONFLICT', 'Za to dziecko zbiórka jest już opłacona');
  if (amount > remaining) fail(400, 'VALIDATION_ERROR', 'Kwota większa niż pozostało do zapłaty', { amount: `Maksymalnie ${formatPLN(remaining)}` });
  if (!f.allowPartialPayments && amount !== remaining)
    fail(400, 'VALIDATION_ERROR', 'Ta zbiórka nie pozwala na wpłaty w częściach', { amount: 'Wpłać pełną kwotę' });
}

const ok = <T extends DefaultBodyType>(data: T, status = 200) => {
  persist();
  return HttpResponse.json(data, { status });
};

const generateCode = (className: string) =>
  `${className.slice(0, 4)}-${Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')}`;

function reportFor(title: string, subtitle: string, txs: MTransaction[], missing: number, from?: string, to?: string): ReportDto {
  const inRange = txs
    .filter((t) => (!from || t.createdAt.slice(0, 10) >= from) && (!to || t.createdAt.slice(0, 10) <= to))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let paidIn = 0;
  let withdrawn = 0;
  const rows = inRange.map((t) => {
    const child = t.childId ? childById(t.childId) : undefined;
    const f = t.fundraiserId ? fundraiserById(t.fundraiserId) : undefined;
    const who = userById(t.initiatedById)!;
    let operation = '';
    let amount = t.amount;
    switch (t.type) {
      case 'CONTRIBUTION':
        paidIn += t.amount;
        operation = `Wpłata za ${child ? `${child.firstName} ${child.lastName}` : '—'}${f && paidFor(f.id, t.childId!) < f.amountPerChild ? ' (część)' : ''}`;
        break;
      case 'CONTRIBUTION_WITHDRAWAL':
        paidIn -= t.amount;
        amount = -t.amount;
        operation = `Wycofanie wpłaty za ${child?.firstName ?? '—'}`;
        break;
      case 'TREASURER_WITHDRAWAL':
        withdrawn += t.amount;
        amount = -t.amount;
        operation = `Wypłata: ${t.title ?? ''}`;
        break;
      case 'TREASURER_DEPOSIT':
        withdrawn -= t.amount;
        operation = `Zwrot na zbiórkę: ${t.title ?? ''}`;
        break;
      case 'REFUND':
        withdrawn += t.amount; // refunds also leave the fundraiser account
        amount = -t.amount;
        operation = `Zwrot dla rodzica${child ? ` (${child.firstName})` : ''}`;
        break;
      default:
        operation = t.title ?? t.type;
    }
    return {
      id: t.id,
      date: t.createdAt,
      operation: f && !title.includes(f.title) ? `${f.title}: ${operation}` : operation,
      person: `${who.firstName} ${who.lastName}`,
      amount,
    };
  });
  const balance = paidIn - withdrawn;
  const generatedAt = new Date().toISOString();
  return {
    title,
    subtitle: `${subtitle} · wygenerowano ${new Date().toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    generatedAt,
    summary: { paidIn, withdrawn, balance, missing },
    rows,
  };
}

function conversationSummary(convId: string, viewer: MUser): ConversationSummary {
  const c = db.conversations.find((x) => x.id === convId)!;
  const msgs = db.messages.filter((m) => m.conversationId === c.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const last = msgs.at(-1);
  const lastRead = c.lastRead[viewer.id] ?? '';
  let title = '';
  let subtitle = '';
  if (c.type === 'CLASS_GROUP') {
    const cls = classById(c.classId!)!;
    title = `Klasa ${cls.name}`;
    subtitle = `Skarbnik i ${Math.max(0, c.memberIds.length - 1)} rodziców`;
  } else {
    const other = userById(c.memberIds.find((id) => id !== viewer.id) ?? viewer.id)!;
    title = other.role === 'ADMIN' ? 'Administrator' : `${other.firstName} ${other.lastName}`;
    const cls = c.classId ? classById(c.classId) : undefined;
    subtitle = c.type === 'ADMIN_TREASURER' ? (viewer.role === 'ADMIN' ? `Skarbnik · ${cls?.name ?? ''}` : 'Kontakt z administratorem') : 'Rodzic';
  }
  const lastSender = last ? userById(last.senderId) : undefined;
  return {
    id: c.id,
    type: c.type,
    title,
    subtitle,
    lastMessage:
      last && lastSender ? { content: last.content, senderName: lastSender.id === viewer.id ? 'Ty' : lastSender.firstName, createdAt: last.createdAt } : null,
    unreadCount: msgs.filter((m) => m.senderId !== viewer.id && m.createdAt > lastRead).length,
  };
}

function requireMember(convId: string, user: MUser) {
  const c = db.conversations.find((x) => x.id === convId);
  if (!c || !c.memberIds.includes(user.id)) fail(404, 'NOT_FOUND', 'Nie znaleziono rozmowy');
  return c;
}

// ───────────── handlers ─────────────

export const handlers = [
  // ── auth ──
  http.post(`${API}/auth/login`, async ({ request }) => {
    const input = await body(request, loginSchema);
    const user = db.users.find((u) => u.email === input.email);
    if (!user || user.password !== input.password) fail(401, 'UNAUTHORIZED', 'Nieprawidłowy e-mail lub hasło');
    if (user.isBlocked) fail(403, 'ACCOUNT_BLOCKED', 'Twoje konto zostało zablokowane przez administratora');
    return ok({ token: `mock-token-${user.id}`, user: toCurrentUser(user) });
  }),

  http.post(`${API}/auth/register`, async ({ request }) => {
    const input = await body(request, registerSchema);
    if (db.users.some((u) => u.email === input.email))
      fail(409, 'CONFLICT', 'Konto z tym adresem e-mail już istnieje', { email: 'Ten adres e-mail jest już zajęty' });
    if (input.classCode && !db.classes.some((c) => c.code === input.classCode))
      fail(422, 'INVALID_CLASS_CODE', 'Nie znaleziono klasy o tym kodzie', { classCode: 'Nie znaleziono klasy o tym kodzie' });
    const id = newId('u');
    const walletAccountId = `acc-${id}`;
    db.accounts.push({ id: walletAccountId, type: 'PARENT', number: generateInternalAccountNumber() });
    const user: MUser = {
      id,
      email: input.email,
      password: input.password,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: null,
      role: 'PARENT',
      isBlocked: false,
      walletAccountId,
      externalIban: null,
    };
    db.users.push(user);
    return ok({ token: `mock-token-${user.id}`, user: toCurrentUser(user) }, 201);
  }),

  http.get(`${API}/auth/me`, ({ request }) => ok(toCurrentUser(auth(request)))),

  http.patch(`${API}/me`, async ({ request }) => {
    const user = auth(request);
    const input = await body(request, profileSchema);
    if (db.users.some((u) => u.email === input.email && u.id !== user.id))
      fail(409, 'CONFLICT', 'Ten adres e-mail jest już zajęty', { email: 'Ten adres e-mail jest już zajęty' });
    Object.assign(user, { firstName: input.firstName, lastName: input.lastName, email: input.email, phone: input.phone ?? null });
    return ok(toCurrentUser(user));
  }),

  http.put(`${API}/me/bank-account`, async ({ request }) => {
    const user = auth(request);
    const { iban } = await body(request, bankAccountSchema);
    user.externalIban = iban;
    return ok(toCurrentUser(user));
  }),

  // ── dashboard ──
  http.get(`${API}/dashboard`, ({ request }) => {
    const user = auth(request);
    const myChildren = db.children.filter((c) => c.parentId === user.id);
    const due = visibleFundraisers(user.id)
      .filter((f) => f.status === 'ACTIVE' && !f.isBlocked)
      .map((f) => ({
        f,
        due: f.participantIds.filter((id) => childById(id)?.parentId === user.id).reduce((s, id) => s + Math.max(0, f.amountPerChild - paidFor(f.id, id)), 0),
      }))
      .filter((x) => x.due > 0);
    const year = String(new Date().getFullYear());
    const myContribs = db.transactions.filter((t) => t.type === 'CONTRIBUTION' && t.initiatedById === user.id && t.createdAt.startsWith(year));
    const lastRefund = db.transactions
      .filter((t) => t.type === 'REFUND' && t.toAccountId === user.walletAccountId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const dto: DashboardDto = {
      amountDue: due.reduce((s, x) => s + x.due, 0),
      dueFundraisers: due.length,
      nearestDeadline: due.map((x) => x.f.endDate).sort()[0] ?? null,
      paidThisYear: myContribs.reduce((s, t) => s + t.amount, 0),
      paidFundraisersThisYear: new Set(myContribs.map((t) => t.fundraiserId)).size,
      childrenCount: myChildren.length,
      walletBalance: balanceOf(user.walletAccountId),
      lastRefundTitle: lastRefund ? (fundraiserById(lastRefund.fundraiserId!)?.title ?? null) : null,
      recentOperations: walletRows(user)
        .filter((r) => r.type !== 'TOP_UP')
        .slice(0, 5),
    };
    return ok(dto);
  }),

  http.post(`${API}/payments/pay-all`, ({ request }) => {
    const user = auth(request);
    const result: PaymentResult = { paidAmount: 0, fromWallet: 0, fromBank: 0, walletBalance: 0 };
    const due = visibleFundraisers(user.id)
      .filter((x) => x.status === 'ACTIVE' && !x.isBlocked)
      .flatMap((f) =>
        f.participantIds
          .filter((id) => childById(id)?.parentId === user.id)
          .map((childId) => ({ f, childId, remaining: f.amountPerChild - paidFor(f.id, childId) })),
      )
      .filter((x) => x.remaining > 0);
    // all-or-nothing: check funds for the whole batch BEFORE moving any money
    const total = due.reduce((s, x) => s + x.remaining, 0);
    if (total > balanceOf(user.walletAccountId) && !user.externalIban)
      fail(422, 'NO_BANK_ACCOUNT', 'Brakuje środków w Portfelu. Dodaj rachunek bankowy w „Moje konto”.');
    for (const { f, childId, remaining } of due) {
      const r = payFromWalletAndBank(user, f, childId, remaining);
      result.paidAmount += r.paidAmount;
      result.fromWallet += r.fromWallet;
      result.fromBank += r.fromBank;
    }
    result.walletBalance = balanceOf(user.walletAccountId);
    return ok(result);
  }),

  // ── children ──
  http.get(`${API}/children`, ({ request }) => {
    const user = auth(request);
    return ok(db.children.filter((c) => c.parentId === user.id).map((c) => toChildDto(c, user.id)));
  }),

  http.post(`${API}/children`, async ({ request }) => {
    const user = auth(request);
    const input = await body(request, childSchema);
    const child = {
      id: newId('ch'),
      parentId: user.id,
      firstName: input.firstName,
      lastName: input.lastName,
      birthDate: input.birthDate,
      avatarUrl: input.avatarUrl || null,
    };
    db.children.push(child);
    return ok(toChildDto(child, user.id), 201);
  }),

  http.patch(`${API}/children/:id`, async ({ request, params }) => {
    const user = auth(request);
    const child = childById(String(params.id));
    if (!child || child.parentId !== user.id) fail(404, 'NOT_FOUND', 'Nie znaleziono dziecka');
    const input = await body(request, childSchema);
    Object.assign(child, { firstName: input.firstName, lastName: input.lastName, birthDate: input.birthDate, avatarUrl: input.avatarUrl || null });
    return ok(toChildDto(child, user.id));
  }),

  http.delete(`${API}/children/:id`, ({ request, params }) => {
    const user = auth(request);
    const child = childById(String(params.id));
    if (!child || child.parentId !== user.id) fail(404, 'NOT_FOUND', 'Nie znaleziono dziecka');
    if (db.transactions.some((t) => t.childId === child.id)) fail(409, 'CONFLICT', 'Nie można usunąć dziecka z historią wpłat. Wypisz je z klasy.');
    db.children = db.children.filter((c) => c.id !== child.id);
    db.enrollments = db.enrollments.filter((e) => e.childId !== child.id);
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/children/:id/join-class`, async ({ request, params }) => {
    const user = auth(request);
    const child = childById(String(params.id));
    if (!child || child.parentId !== user.id) fail(404, 'NOT_FOUND', 'Nie znaleziono dziecka');
    const { code } = await body(request, joinClassSchema);
    const cls = db.classes.find((c) => c.code === code);
    if (!cls || (cls.codeExpiresAt && cls.codeExpiresAt < new Date().toISOString().slice(0, 10)))
      fail(422, 'INVALID_CLASS_CODE', 'Kod jest nieprawidłowy lub wygasł', { code: 'Kod jest nieprawidłowy lub wygasł' });
    if (activeEnrollment(child.id)) fail(409, 'CONFLICT', 'Dziecko jest już przypisane do klasy. Najpierw je wypisz.');
    // the treasurer's own child is approved immediately, others wait for confirmation
    db.enrollments.push({
      id: newId('en'),
      childId: child.id,
      classId: cls.id,
      status: cls.treasurerId === user.id ? 'ACTIVE' : 'PENDING',
      requestedAt: new Date().toISOString(),
    });
    return ok(toChildDto(child, user.id));
  }),

  http.post(`${API}/children/:id/leave-class`, ({ request, params }) => {
    const user = auth(request);
    const child = childById(String(params.id));
    if (!child || child.parentId !== user.id) fail(404, 'NOT_FOUND', 'Nie znaleziono dziecka');
    const e = activeEnrollment(child.id);
    if (!e) fail(409, 'CONFLICT', 'Dziecko nie jest przypisane do klasy');
    e.status = 'REMOVED';
    return ok(toChildDto(child, user.id));
  }),

  // ── classes ──
  http.get(`${API}/classes`, ({ request }) => {
    const user = auth(request);
    return ok(userClassIds(user.id).map((id) => toClassSummary(id, user.id)));
  }),

  http.post(`${API}/classes`, async ({ request }) => {
    const user = auth(request);
    const input = await body(request, createClassSchema);
    const id = newId('c');
    db.classes.push({ id, ...input, treasurerId: user.id, code: generateCode(input.name), codeExpiresAt: null });
    db.conversations.push({ id: newId('conv'), type: 'CLASS_GROUP', classId: id, memberIds: [user.id], lastRead: {} });
    return ok(toClassDetail(id, user.id), 201);
  }),

  http.get(`${API}/classes/:id`, ({ request, params }) => {
    const user = auth(request);
    const id = String(params.id);
    if (!classById(id) || !userClassIds(user.id).includes(id)) fail(404, 'NOT_FOUND', 'Nie znaleziono klasy');
    return ok(toClassDetail(id, user.id));
  }),

  http.get(`${API}/classes/:id/children`, ({ request, params }) => {
    const user = auth(request);
    const id = String(params.id);
    if (!userClassIds(user.id).includes(id)) fail(404, 'NOT_FOUND', 'Nie znaleziono klasy');
    const active = db.fundraisers.filter((f) => f.classId === id && f.status === 'ACTIVE' && !f.isBlocked);
    const rows: ClassChildRow[] = classChildIds(id).map((childId) => {
      const child = childById(childId)!;
      const parent = userById(child.parentId)!;
      const mine = active.filter((f) => f.participantIds.includes(childId));
      return {
        childId,
        firstName: child.firstName,
        lastName: child.lastName,
        birthDate: child.birthDate,
        avatarUrl: child.avatarUrl ?? null,
        parent: person(parent),
        paidFundraisers: mine.filter((f) => paidFor(f.id, childId) >= f.amountPerChild).length,
        activeFundraisers: mine.length,
        amountDue: amountDueFor(childId),
      };
    });
    return ok(rows.sort((a, b) => a.lastName.localeCompare(b.lastName, 'pl')));
  }),

  http.get(`${API}/classes/:id/pending`, ({ request, params }) => {
    const user = auth(request);
    const id = String(params.id);
    requireTreasurer(id, user);
    return ok(
      db.enrollments
        .filter((e) => e.classId === id && e.status === 'PENDING')
        .map((e) => {
          const child = childById(e.childId)!;
          return {
            enrollmentId: e.id,
            child: { id: child.id, firstName: child.firstName, lastName: child.lastName },
            parent: person(userById(child.parentId)!),
            requestedAt: e.requestedAt,
          };
        }),
    );
  }),

  http.post(`${API}/classes/:id/enrollments/:enrollmentId/:action`, ({ request, params }) => {
    const user = auth(request);
    const classId = String(params.id);
    requireTreasurer(classId, user);
    const e = db.enrollments.find((x) => x.id === params.enrollmentId && x.classId === classId && x.status === 'PENDING');
    if (!e) fail(404, 'NOT_FOUND', 'Nie znaleziono prośby');
    if (params.action === 'approve') {
      e.status = 'ACTIVE';
      const parentId = childById(e.childId)!.parentId;
      const conv = db.conversations.find((c) => c.type === 'CLASS_GROUP' && c.classId === classId);
      if (conv && !conv.memberIds.includes(parentId)) conv.memberIds.push(parentId);
    } else e.status = 'REMOVED';
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/classes/:id/invite-code`, ({ request, params }) => {
    const user = auth(request);
    const cls = classById(String(params.id));
    requireTreasurer(String(params.id), user);
    cls!.code = generateCode(cls!.name);
    return ok({ code: cls!.code, expiresAt: cls!.codeExpiresAt });
  }),

  http.delete(`${API}/classes/:id/children/:childId`, ({ request, params }) => {
    const user = auth(request);
    requireTreasurer(String(params.id), user);
    const e = db.enrollments.find((x) => x.classId === params.id && x.childId === params.childId && x.status === 'ACTIVE');
    if (!e) fail(404, 'NOT_FOUND', 'Dziecko nie należy do tej klasy');
    e.status = 'REMOVED';
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  // ── fundraisers ──
  http.get(`${API}/fundraisers`, ({ request }) => {
    const user = auth(request);
    const classId = new URL(request.url).searchParams.get('classId');
    const list = visibleFundraisers(user.id).filter((f) => !classId || f.classId === classId);
    return ok(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((f) => toFundraiserSummary(f, user.id)));
  }),

  http.post(`${API}/fundraisers`, async ({ request }) => {
    const user = auth(request);
    const input = await body(request, createFundraiserSchema);
    requireTreasurer(input.classId, user);
    const id = newId('f');
    const accountId = `acc-${id}`;
    db.accounts.push({ id: accountId, type: 'FUNDRAISER', number: generateInternalAccountNumber() });
    const f: MFundraiser = {
      id,
      accountId,
      classId: input.classId,
      authorId: user.id,
      title: input.title,
      goal: input.goal,
      description: input.description || null,
      logoUrl: input.logoUrl || null,
      amountPerChild: input.amountPerChild,
      startDate: input.startDate,
      endDate: input.endDate,
      allowPartialPayments: input.allowPartialPayments,
      status: 'ACTIVE',
      isBlocked: false,
      participantIds: classChildIds(input.classId), // snapshot of ACTIVE children at creation
      createdAt: new Date().toISOString(),
    };
    db.fundraisers.push(f);
    return ok(toFundraiserDetail(f, user.id), 201);
  }),

  http.get(`${API}/fundraisers/:id`, ({ request, params }) => {
    const user = auth(request);
    return ok(toFundraiserDetail(getFundraiser(String(params.id), user), user.id));
  }),

  http.patch(`${API}/fundraisers/:id`, async ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireManage(f, user);
    requireOpen(f);
    const input = await body(request, updateFundraiserSchema);
    const dateIssue = fundraiserDatesIssue(input, f.startDate);
    if (dateIssue) fail(400, 'VALIDATION_ERROR', 'Popraw zaznaczone pola', { [dateIssue.path]: dateIssue.message });
    Object.assign(f, { ...input, description: input.description || null, logoUrl: input.logoUrl || null });
    return ok(toFundraiserDetail(f, user.id));
  }),

  http.post(`${API}/fundraisers/:id/close`, ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireManage(f, user);
    requireOpen(f);
    // refund the remaining balance to payers, proportionally to what each one paid
    const balance = balanceOf(f.accountId);
    const byPayer = new Map<string, number>();
    for (const t of db.transactions.filter((x) => x.fundraiserId === f.id)) {
      if (t.type === 'CONTRIBUTION') byPayer.set(t.initiatedById, (byPayer.get(t.initiatedById) ?? 0) + t.amount);
      if (t.type === 'CONTRIBUTION_WITHDRAWAL') byPayer.set(t.initiatedById, (byPayer.get(t.initiatedById) ?? 0) - t.amount);
    }
    const totalPaid = [...byPayer.values()].reduce((s, v) => s + v, 0);
    let left = balance;
    const payers = [...byPayer.entries()].filter(([, v]) => v > 0);
    payers.forEach(([payerId, paid], i) => {
      const share = i === payers.length - 1 ? left : Math.floor((balance * paid) / totalPaid);
      left -= share;
      if (share > 0)
        addTx({
          type: 'REFUND',
          fromAccountId: f.accountId,
          toAccountId: userById(payerId)!.walletAccountId,
          amount: share,
          fundraiserId: f.id,
          initiatedById: user.id,
          title: `Zwrot: ${f.title}`,
        });
    });
    f.status = 'CLOSED';
    return ok(toFundraiserDetail(f, user.id));
  }),

  http.get(`${API}/fundraisers/:id/transactions`, ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    const kind = new URL(request.url).searchParams.get('kind') ?? 'payments';
    const types: Record<string, MTransaction['type'][]> = {
      payments: ['CONTRIBUTION', 'CONTRIBUTION_WITHDRAWAL'],
      withdrawals: ['TREASURER_WITHDRAWAL', 'TREASURER_DEPOSIT'],
      refunds: ['REFUND'],
    };
    const rows: FundraiserTransactionRow[] = db.transactions
      .filter((t) => t.fundraiserId === f.id && (types[kind] ?? types.payments).includes(t.type))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((t) => {
        const child = t.childId ? childById(t.childId) : undefined;
        const who = userById(t.initiatedById)!;
        return {
          id: t.id,
          type: t.type,
          child: child ? { id: child.id, firstName: child.firstName, lastName: child.lastName } : null,
          person: t.type === 'REFUND' ? person(userById(db.users.find((u) => u.walletAccountId === t.toAccountId)!.id)!) : person(who),
          title: t.title,
          createdAt: t.createdAt,
          amount: t.amount,
          childStatus: child && t.type === 'CONTRIBUTION' ? statusFor(paidFor(f.id, child.id), f.amountPerChild) : null,
        };
      });
    return ok(rows);
  }),

  http.post(`${API}/fundraisers/:id/payments`, async ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireOpen(f);
    const { childId, amount } = await body(request, paymentSchema);
    validatePayment(f, childId, amount);
    return ok(payFromWalletAndBank(user, f, childId, amount));
  }),

  http.post(`${API}/fundraisers/:id/payments/:childId/withdraw`, ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireOpen(f);
    const childId = String(params.childId);
    // a parent can withdraw only what THEY paid for this child
    const mine = db.transactions
      .filter((t) => t.fundraiserId === f.id && t.childId === childId && t.initiatedById === user.id)
      .reduce((s, t) => s + (t.type === 'CONTRIBUTION' ? t.amount : t.type === 'CONTRIBUTION_WITHDRAWAL' ? -t.amount : 0), 0);
    if (mine <= 0) fail(409, 'CONFLICT', 'Nie masz wpłat do wycofania za to dziecko');
    addTx({
      type: 'CONTRIBUTION_WITHDRAWAL',
      fromAccountId: f.accountId,
      toAccountId: user.walletAccountId,
      amount: mine,
      fundraiserId: f.id,
      childId,
      initiatedById: user.id,
    });
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/fundraisers/:id/withdraw`, async ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireManage(f, user);
    requireOpen(f);
    const { amount, title } = await body(request, withdrawSchema);
    if (amount > balanceOf(f.accountId))
      fail(422, 'INSUFFICIENT_FUNDS', 'Na koncie zbiórki nie ma tyle środków', { amount: `Saldo zbiórki: ${formatPLN(balanceOf(f.accountId))}` });
    addTx({
      type: 'TREASURER_WITHDRAWAL',
      fromAccountId: f.accountId,
      toAccountId: user.walletAccountId,
      amount,
      fundraiserId: f.id,
      initiatedById: user.id,
      title,
    });
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/fundraisers/:id/deposit`, async ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireManage(f, user);
    requireOpen(f);
    const { amount } = await body(request, depositSchema);
    if (amount > balanceOf(user.walletAccountId))
      fail(422, 'INSUFFICIENT_FUNDS', 'Masz za mało środków w Portfelu', { amount: `W Portfelu: ${formatPLN(balanceOf(user.walletAccountId))}` });
    addTx({
      type: 'TREASURER_DEPOSIT',
      fromAccountId: user.walletAccountId,
      toAccountId: f.accountId,
      amount,
      fundraiserId: f.id,
      initiatedById: user.id,
      title: 'Zwrot środków na zbiórkę',
    });
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/fundraisers/:id/invoices`, async ({ request, params }) => {
    const user = auth(request);
    const f = getFundraiser(String(params.id), user);
    requireManage(f, user);
    const input = await body(request, invoiceSchema);
    const invoice = { id: newId('inv'), fundraiserId: f.id, ...input, createdAt: new Date().toISOString() };
    db.invoices.push(invoice);
    const { fundraiserId: _omit, ...dto } = invoice;
    return ok(dto, 201);
  }),

  http.post(`${API}/uploads`, async ({ request }) => {
    auth(request);
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) fail(400, 'VALIDATION_ERROR', 'Brak pliku', { file: 'Dołącz plik' });
    // mock: keep the file in the browser as an object URL
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `/uploads/${encodeURIComponent(file.name)}`;
    return ok({ url }, 201);
  }),

  // ── wallet ──
  http.get(`${API}/wallet`, ({ request }) => {
    const user = auth(request);
    const month = new Date().toISOString().slice(0, 7);
    const refunds = db.transactions
      .filter((t) => t.type === 'REFUND' && t.toAccountId === user.walletAccountId && t.createdAt.startsWith(month))
      .reduce((s, t) => s + t.amount, 0);
    return ok({
      accountNumber: db.accounts.find((a) => a.id === user.walletAccountId)!.number,
      balance: balanceOf(user.walletAccountId),
      externalIban: user.externalIban,
      refundsThisMonth: refunds,
    });
  }),

  http.get(`${API}/wallet/transactions`, ({ request }) => ok(walletRows(auth(request)))),

  http.post(`${API}/wallet/top-up`, async ({ request }) => {
    const user = auth(request);
    const { amount } = await body(request, topUpSchema);
    if (!user.externalIban) fail(422, 'NO_BANK_ACCOUNT', 'Najpierw dodaj rachunek bankowy w „Moje konto”');
    addTx({
      type: 'TOP_UP',
      fromAccountId: EXTERNAL_ACCOUNT_ID,
      toAccountId: user.walletAccountId,
      amount,
      initiatedById: user.id,
      title: 'Doładowanie Portfela',
    });
    return ok({
      accountNumber: db.accounts.find((a) => a.id === user.walletAccountId)!.number,
      balance: balanceOf(user.walletAccountId),
      externalIban: user.externalIban,
      refundsThisMonth: 0,
    });
  }),

  http.post(`${API}/wallet/payout`, async ({ request }) => {
    const user = auth(request);
    const { iban, amount } = await body(request, payoutSchema);
    if (amount > balanceOf(user.walletAccountId))
      fail(422, 'INSUFFICIENT_FUNDS', 'Masz za mało środków w Portfelu', { amount: `Dostępne: ${formatPLN(balanceOf(user.walletAccountId))}` });
    addTx({
      type: 'EXTERNAL_PAYOUT',
      fromAccountId: user.walletAccountId,
      toAccountId: EXTERNAL_ACCOUNT_ID,
      amount,
      initiatedById: user.id,
      externalIban: iban,
      title: 'Przelew zewnętrzny',
    });
    return ok({
      accountNumber: db.accounts.find((a) => a.id === user.walletAccountId)!.number,
      balance: balanceOf(user.walletAccountId),
      externalIban: user.externalIban,
      refundsThisMonth: 0,
    });
  }),

  // ── reports ──
  http.get(`${API}/reports/:type/:id`, ({ request, params }) => {
    const user = auth(request);
    const url = new URL(request.url);
    const parsed = reportQuerySchema.safeParse({ from: url.searchParams.get('from') ?? undefined, to: url.searchParams.get('to') ?? undefined });
    if (!parsed.success) fail(400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    const { from, to } = parsed.data;
    const id = String(params.id);
    if (params.type === 'fundraiser') {
      const f = getFundraiser(id, user);
      const { paidIn } = fundraiserTotals(f);
      const txs = db.transactions.filter((t) => t.fundraiserId === f.id && t.type !== 'TOP_UP' && t.type !== 'EXTERNAL_PAYOUT');
      return ok(
        reportFor(
          `Raport zbiórki: ${f.title}`,
          `Klasa ${classById(f.classId)!.name}`,
          txs,
          Math.max(0, f.amountPerChild * f.participantIds.length - paidIn),
          from,
          to,
        ),
      );
    }
    if (params.type === 'child') {
      const child = childById(id);
      const e = child ? db.enrollments.find((x) => x.childId === child.id && x.status === 'ACTIVE') : undefined;
      if (!child || (child.parentId !== user.id && !(e && isTreasurer(user.id, e.classId)))) fail(404, 'NOT_FOUND', 'Nie znaleziono dziecka');
      const txs = db.transactions.filter((t) => t.childId === child.id && ['CONTRIBUTION', 'CONTRIBUTION_WITHDRAWAL', 'REFUND'].includes(t.type));
      return ok(
        reportFor(
          `Raport dziecka: ${child.firstName} ${child.lastName}`,
          e ? `Klasa ${classById(e.classId)!.name}` : 'Bez klasy',
          txs,
          amountDueFor(child.id),
          from,
          to,
        ),
      );
    }
    if (params.type === 'class') {
      if (!userClassIds(user.id).includes(id)) fail(404, 'NOT_FOUND', 'Nie znaleziono klasy');
      const fIds = new Set(db.fundraisers.filter((f) => f.classId === id).map((f) => f.id));
      const txs = db.transactions.filter((t) => t.fundraiserId && fIds.has(t.fundraiserId) && t.type !== 'TOP_UP' && t.type !== 'EXTERNAL_PAYOUT');
      const missing = db.fundraisers
        .filter((f) => fIds.has(f.id) && f.status === 'ACTIVE')
        .reduce((s, f) => s + Math.max(0, f.amountPerChild * f.participantIds.length - fundraiserTotals(f).paidIn), 0);
      return ok(reportFor(`Raport klasy ${classById(id)!.name}`, classById(id)!.schoolName, txs, missing, from, to));
    }
    fail(404, 'NOT_FOUND', 'Nieznany typ raportu');
  }),

  // ── chat ──
  http.get(`${API}/conversations`, ({ request }) => {
    const user = auth(request);
    const list = db.conversations.filter((c) => c.memberIds.includes(user.id)).map((c) => conversationSummary(c.id, user));
    return ok(list.sort((a, b) => (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '')));
  }),

  http.get(`${API}/conversations/contacts`, ({ request }) => {
    const user = auth(request);
    const classIds = user.role === 'ADMIN' ? db.classes.map((c) => c.id) : userClassIds(user.id);
    const contacts = new Map<string, { userId: string; firstName: string; lastName: string; subtitle: string }>();
    for (const classId of classIds) {
      const cls = classById(classId)!;
      const ids = user.role === 'ADMIN' ? [cls.treasurerId] : [cls.treasurerId, ...classChildIds(classId).map((c) => childById(c)!.parentId)];
      for (const id of ids) {
        if (id === user.id || contacts.has(id)) continue;
        const u = userById(id)!;
        contacts.set(id, {
          userId: id,
          firstName: u.firstName,
          lastName: u.lastName,
          subtitle: `${cls.treasurerId === id ? 'Skarbnik' : 'Rodzic'} · Klasa ${cls.name}`,
        });
      }
    }
    return ok([...contacts.values()].sort((a, b) => a.lastName.localeCompare(b.lastName, 'pl')));
  }),

  http.post(`${API}/conversations`, async ({ request }) => {
    const user = auth(request);
    const { userId } = await body(request, startConversationSchema);
    const other = userById(userId);
    if (!other || other.id === user.id) fail(404, 'NOT_FOUND', 'Nie znaleziono użytkownika');
    const type = user.role === 'ADMIN' || other.role === 'ADMIN' ? 'ADMIN_TREASURER' : 'DIRECT';
    let conv = db.conversations.find((c) => c.type === type && c.memberIds.length === 2 && c.memberIds.includes(user.id) && c.memberIds.includes(other.id));
    if (!conv) {
      const treasurerClass = db.classes.find((c) => c.treasurerId === (user.role === 'ADMIN' ? other.id : user.id));
      conv = {
        id: newId('conv'),
        type,
        classId: type === 'ADMIN_TREASURER' ? (treasurerClass?.id ?? null) : null,
        memberIds: [user.id, other.id],
        lastRead: {},
      };
      db.conversations.push(conv);
    }
    return ok(conversationSummary(conv.id, user), 201);
  }),

  http.get(`${API}/conversations/:id/messages`, ({ request, params }) => {
    const user = auth(request);
    const conv = requireMember(String(params.id), user);
    const msgs: ChatMessage[] = db.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        sender: person(userById(m.senderId)!),
        content: m.content,
        createdAt: m.createdAt,
        isMine: m.senderId === user.id,
      }));
    return ok(msgs);
  }),

  http.post(`${API}/conversations/:id/messages`, async ({ request, params }) => {
    const user = auth(request);
    const conv = requireMember(String(params.id), user);
    const { content } = await body(request, messageSchema);
    const m = { id: newId('m'), conversationId: conv.id, senderId: user.id, content, createdAt: new Date().toISOString() };
    db.messages.push(m);
    conv.lastRead[user.id] = m.createdAt;
    const dto: ChatMessage = { id: m.id, conversationId: m.conversationId, sender: person(user), content: m.content, createdAt: m.createdAt, isMine: true };
    return ok(dto, 201);
  }),

  http.post(`${API}/conversations/:id/read`, ({ request, params }) => {
    const user = auth(request);
    const conv = requireMember(String(params.id), user);
    conv.lastRead[user.id] = new Date().toISOString();
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  // ── admin ──
  http.get(`${API}/admin/stats`, ({ request }) => {
    admin(request);
    const totalFunds = db.accounts.filter((a) => a.type !== 'EXTERNAL_WORLD').reduce((s, a) => s + balanceOf(a.id), 0);
    return ok({
      totalFunds,
      users: db.users.filter((u) => u.role === 'PARENT').length,
      treasurers: new Set(db.classes.map((c) => c.treasurerId)).size,
      activeFundraisers: db.fundraisers.filter((f) => f.status === 'ACTIVE' && !f.isBlocked).length,
    });
  }),

  http.get(`${API}/admin/users`, ({ request }) => {
    admin(request);
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const treasurersOnly = url.searchParams.get('treasurers') === 'true';
    const rows = db.users
      .filter((u) => u.role === 'PARENT')
      .map((u) => {
        const treasured = db.classes.filter((c) => c.treasurerId === u.id);
        const childClasses = db.children
          .filter((c) => c.parentId === u.id)
          .map((c) => db.enrollments.find((e) => e.childId === c.id && e.status === 'ACTIVE'))
          .filter((e): e is NonNullable<typeof e> => !!e)
          .map((e) => classById(e.classId)!.name);
        return {
          id: u.id,
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          role: u.role,
          isTreasurer: treasured.length > 0,
          classNames: [...new Set([...treasured.map((c) => c.name), ...childClasses])],
          isBlocked: u.isBlocked,
        };
      })
      .filter((r) => (!treasurersOnly || r.isTreasurer) && (!q || `${r.firstName} ${r.lastName} ${r.email}`.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.isTreasurer) - Number(a.isTreasurer) || a.lastName.localeCompare(b.lastName, 'pl'));
    return ok(rows);
  }),

  http.get(`${API}/admin/fundraisers`, ({ request }) => {
    admin(request);
    const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase();
    return ok(
      db.fundraisers
        .filter((f) => !q || f.title.toLowerCase().includes(q))
        .map((f) => {
          const t = userById(f.authorId)!;
          return {
            id: f.id,
            title: f.title,
            className: classById(f.classId)!.name,
            treasurerName: `${t.firstName} ${t.lastName}`,
            balance: balanceOf(f.accountId),
            status: f.status,
            isBlocked: f.isBlocked,
          };
        }),
    );
  }),

  http.get(`${API}/admin/alerts`, ({ request }) => {
    admin(request);
    const alerts: AdminAlert[] = [];
    for (const f of db.fundraisers) {
      const hasWithdrawal = db.transactions.some((t) => t.fundraiserId === f.id && t.type === 'TREASURER_WITHDRAWAL');
      if (hasWithdrawal && !db.invoices.some((i) => i.fundraiserId === f.id))
        alerts.push({
          id: `a-f-${f.id}`,
          title: `Zbiórka „${f.title}” · ${classById(f.classId)!.name}`,
          description: 'Wypłata bez faktury',
          targetType: 'FUNDRAISER',
          targetId: f.id,
        });
    }
    for (const u of db.users.filter((x) => x.isBlocked))
      alerts.push({ id: `a-u-${u.id}`, title: `Konto ${u.firstName} ${u.lastName}`, description: 'Zablokowane', targetType: 'USER', targetId: u.id });
    return ok(alerts);
  }),

  http.post(`${API}/admin/:target/:id/:action`, async ({ request, params }) => {
    admin(request);
    const { target, id, action } = params as { target: string; id: string; action: string };
    if (action === 'block') await body(request, blockSchema);
    const entity = target === 'users' ? userById(id) : target === 'fundraisers' ? fundraiserById(id) : undefined;
    if (!entity || !['block', 'unblock'].includes(action)) fail(404, 'NOT_FOUND', 'Nie znaleziono');
    if ('role' in entity && entity.role === 'ADMIN') fail(403, 'FORBIDDEN', 'Nie można zablokować administratora');
    entity.isBlocked = action === 'block';
    persist();
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/admin/report`, ({ request }) => {
    admin(request);
    const txs = db.transactions.filter((t) => t.fundraiserId && t.type !== 'TOP_UP' && t.type !== 'EXTERNAL_PAYOUT');
    const missing = db.fundraisers
      .filter((f) => f.status === 'ACTIVE')
      .reduce((s, f) => s + Math.max(0, f.amountPerChild * f.participantIds.length - fundraiserTotals(f).paidIn), 0);
    return ok(reportFor('Raport systemowy', 'Wszystkie klasy i zbiórki', txs, missing));
  }),
];
