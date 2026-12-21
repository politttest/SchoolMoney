/**
 * In-memory mock database used by MSW while the real backend is not ready.
 * It mirrors server/prisma/schema.prisma (simplified) and the data from the Figma mockups.
 * Balances are derived from the transaction ledger (sum in − sum out), which is the rule
 * the real backend must keep: accounts.balance == ledger sum at all times.
 */
import type { TransactionType } from '@schoolmoney/shared';

export type MUser = {
  id: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: 'PARENT' | 'ADMIN';
  isBlocked: boolean;
  walletAccountId: string;
  externalIban: string | null;
};
export type MAccount = { id: string; type: 'PARENT' | 'FUNDRAISER' | 'EXTERNAL_WORLD'; number: string };
export type MClass = { id: string; name: string; schoolName: string; schoolYear: string; treasurerId: string; code: string; codeExpiresAt: string | null };
export type MChild = { id: string; parentId: string; firstName: string; lastName: string; birthDate: string | null; avatarUrl?: string | null };
export type MEnrollment = { id: string; childId: string; classId: string; status: 'PENDING' | 'ACTIVE' | 'REMOVED'; requestedAt: string };
export type MFundraiser = {
  id: string;
  classId: string;
  authorId: string;
  accountId: string;
  title: string;
  goal: string;
  description: string | null;
  logoUrl: string | null;
  amountPerChild: number;
  startDate: string;
  endDate: string;
  status: 'ACTIVE' | 'CLOSED' | 'CANCELLED';
  isBlocked: boolean;
  allowPartialPayments: boolean;
  participantIds: string[];
  createdAt: string;
};
export type MTransaction = {
  id: string;
  type: TransactionType;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fundraiserId: string | null;
  childId: string | null;
  initiatedById: string;
  externalIban: string | null;
  title: string | null;
  createdAt: string;
};
export type MInvoice = { id: string; fundraiserId: string; title: string; amount: number; issueDate: string; fileUrl: string; createdAt: string };
export type MConversation = {
  id: string;
  type: 'CLASS_GROUP' | 'DIRECT' | 'ADMIN_TREASURER';
  classId: string | null;
  memberIds: string[];
  lastRead: Record<string, string>;
};
export type MMessage = { id: string; conversationId: string; senderId: string; content: string; createdAt: string };

export type MockDb = {
  users: MUser[];
  accounts: MAccount[];
  classes: MClass[];
  children: MChild[];
  enrollments: MEnrollment[];
  fundraisers: MFundraiser[];
  transactions: MTransaction[];
  invoices: MInvoice[];
  conversations: MConversation[];
  messages: MMessage[];
};

export const EXTERNAL_ACCOUNT_ID = 'acc-external';
export const MOCK_PASSWORD = 'password123';

let seq = 1000;
export const newId = (prefix: string) => `${prefix}-${++seq}`;

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function seed(): MockDb {
  const db: MockDb = {
    users: [],
    accounts: [],
    classes: [],
    children: [],
    enrollments: [],
    fundraisers: [],
    transactions: [],
    invoices: [],
    conversations: [],
    messages: [],
  };
  db.accounts.push({ id: EXTERNAL_ACCOUNT_ID, type: 'EXTERNAL_WORLD', number: 'EXTERNAL' });

  let accNo = 0;
  const addUser = (id: string, firstName: string, lastName: string, extra: Partial<MUser> = {}) => {
    const walletAccountId = `acc-${id}`;
    accNo += 1;
    db.accounts.push({
      id: walletAccountId,
      type: 'PARENT',
      number: `SM${String(10 + accNo).padStart(2, '0')}10200000${String(77413390 + accNo * 7919).padStart(8, '0')}${String(2214 + accNo).padStart(4, '0')}`,
    });
    const email = `${firstName}.${lastName}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l') + '@example.com';
    const user: MUser = {
      id,
      email,
      password: MOCK_PASSWORD,
      firstName,
      lastName,
      phone: null,
      role: 'PARENT',
      isBlocked: false,
      walletAccountId,
      externalIban: 'PL10114020040000360275310042',
      ...extra,
    };
    db.users.push(user);
    return user;
  };

  // ── people (from Figma) ──
  const marta = addUser('u-marta', 'Marta', 'Nowak', { phone: '+48500000000', externalIban: 'PL05109010140000712198004821' });
  db.accounts.find((a) => a.id === marta.walletAccountId)!.number = 'SM4710200000774133902214';
  addUser('u-admin', 'Administrator', 'Systemu', { role: 'ADMIN', email: 'admin@schoolmoney.pl', externalIban: null });
  const robert = addUser('u-robert', 'Robert', 'Bielak', { isBlocked: true, email: 'r.bielak@example.com' });
  const krystyna = addUser('u-krystyna', 'Krystyna', 'Lis');
  const tomasz = addUser('u-tomasz', 'Tomasz', 'Pawlak');
  const kinga = addUser('u-kinga', 'Kinga', 'Sikora', { email: 'kinga.s@example.com' });

  // ── classes ──
  db.classes.push(
    {
      id: 'c-3b',
      name: '3B',
      schoolName: 'Szkoła Podstawowa nr 12 w Łodzi',
      schoolYear: '2026/27',
      treasurerId: marta.id,
      code: '3B-K7QX',
      codeExpiresAt: '2026-12-31',
    },
    {
      id: 'c-1a',
      name: '1A',
      schoolName: 'Szkoła Podstawowa nr 12 w Łodzi',
      schoolYear: '2026/27',
      treasurerId: krystyna.id,
      code: '1A-M2PD',
      codeExpiresAt: null,
    },
    {
      id: 'c-2c',
      name: '2C',
      schoolName: 'Szkoła Podstawowa nr 5 w Łodzi',
      schoolYear: '2026/27',
      treasurerId: robert.id,
      code: '2C-R8TB',
      codeExpiresAt: null,
    },
  );

  const addChild = (classId: string, parent: MUser, firstName: string, lastName: string, birthDate: string, status: MEnrollment['status'] = 'ACTIVE') => {
    const child: MChild = { id: newId('ch'), parentId: parent.id, firstName, lastName, birthDate };
    db.children.push(child);
    db.enrollments.push({ id: newId('en'), childId: child.id, classId, status, requestedAt: '2026-09-02T08:00:00.000Z' });
    return child;
  };

  // 3B — 24 children, initials exactly like the Figma tile grid
  const kids3b: [string, string, string, string?][] = [
    ['Zofia', 'Nowak', '2018-03-14'],
    ['Adam', 'Kaczmarek', '2018-07-02', 'Ewa'],
    ['Blanka', 'Wójcik', '2018-11-29', 'Paweł'],
    ['Michał', 'Pawłowski', '2018-05-10', 'Olga'],
    ['Julia', 'Lis', '2018-02-21', 'Kamil'],
    ['Oskar', 'Sowa', '2018-08-08', 'Beata'],
    ['Hanna', 'Dąbrowska', '2018-01-30', 'Piotr'],
    ['Filip', 'Mazur', '2018-06-17', 'Iwona'],
    ['Lena', 'Zając', '2018-04-04', 'Marek'],
    ['Igor', 'Kowal', '2018-09-12', 'Agata'],
    ['Tymon', 'Grabowski', '2018-10-05', 'Rafał'],
    ['Natalia', 'Czarnecka', '2018-12-01', 'Monika'],
    ['Wiktor', 'Baran', '2018-03-27', 'Łukasz'],
    ['Emilia', 'Rutkowska', '2018-07-19', 'Joanna'],
    ['Kacper', 'Jankowski', '2018-05-23', 'Marcin'],
    ['Pola', 'Adamczyk', '2018-02-11', 'Dorota'],
    ['Dawid', 'Rogalski', '2018-08-30', 'Sławomir'],
    ['Maria', 'Tomczak', '2018-01-08', 'Jan'],
    ['Szymon', 'Wróbel', '2018-11-11', 'Edyta'],
    ['Gabriel', 'Hajduk', '2018-05-21', 'Anna'],
    ['Alicja', 'Olszewska', '2018-09-26', 'Grzegorz'],
    ['Rafał', 'Fijałkowski', '2018-06-06', 'Magda'],
    ['Celina', 'Lewandowska', '2018-04-15', 'Tomasz'],
    ['Yuki', 'Urban', '2018-10-28', 'Kenji'],
  ];
  const c3b = kids3b.map(([fn, ln, bd, parentFirst]) => {
    const parentLast = ln.endsWith('ska') ? ln.replace(/ska$/, 'ski') : ln.endsWith('cka') ? ln.replace(/cka$/, 'cki') : ln;
    const parent = parentFirst ? addUser(`u-${ln.toLowerCase()}`, parentFirst, parentFirst === 'Ewa' || parentFirst === 'Anna' ? ln : parentLast) : marta;
    if (parentFirst === 'Ewa') parent.email = 'ewa.k@example.com';
    if (parentFirst === 'Jan') parent.email = 'jan.t@example.com';
    if (parentFirst === 'Anna') {
      parent.email = 'anna.h@example.com';
      parent.externalIban = null; // demo: parent without a bank account (NO_BANK_ACCOUNT scenario)
    }
    return addChild('c-3b', parent, fn, ln, bd);
  });
  // pending requests (Figma: "Czekają na potwierdzenie")
  const lena = addChild('c-3b', tomasz, 'Lena', 'Pawlak', '2018-06-01', 'PENDING');
  db.enrollments.find((e) => e.childId === lena.id)!.requestedAt = '2026-11-22T10:00:00.000Z';
  const igor = addChild('c-3b', kinga, 'Igor', 'Sikora', '2018-03-03', 'PENDING');
  db.enrollments.find((e) => e.childId === igor.id)!.requestedAt = '2026-11-21T10:00:00.000Z';

  // 1A — Kuba (Marta's son) + 21 others
  const kuba = addChild('c-1a', marta, 'Jakub', 'Nowak', '2020-09-30');
  const names1a = [
    'Ola',
    'Staś',
    'Nina',
    'Antek',
    'Zuzia',
    'Leon',
    'Maja',
    'Franek',
    'Hela',
    'Ignacy',
    'Lilka',
    'Bruno',
    'Tosia',
    'Janek',
    'Iga',
    'Borys',
    'Ida',
    'Kuba',
    'Mila',
    'Olek',
    'Ewka',
  ];
  // every child has its own family; Krystyna (treasurer) is the parent of Ola only
  const parents1a: [string, string][] = [
    ['Agnieszka', 'Kos'],
    ['Bartosz', 'Mróz'],
    ['Daria', 'Bąk'],
    ['Emil', 'Wilk'],
    ['Fabian', 'Kruk'],
    ['Grażyna', 'Zięba'],
    ['Henryk', 'Gil'],
    ['Irena', 'Kania'],
    ['Jacek', 'Dudek'],
    ['Karolina', 'Szpak'],
    ['Leszek', 'Czapla'],
    ['Małgorzata', 'Jeż'],
    ['Norbert', 'Ryś'],
    ['Oliwia', 'Żuraw'],
    ['Patryk', 'Grzyb'],
    ['Renata', 'Pająk'],
    ['Sebastian', 'Słowik'],
    ['Teresa', 'Ptak'],
    ['Wojciech', 'Socha'],
    ['Zenon', 'Kot'],
  ];
  const c1a = names1a.map((fn, i) => {
    if (i === 0) return addChild('c-1a', krystyna, fn, 'Lis', '2020-05-15');
    const [pf, pl] = parents1a[i - 1];
    const birth = `2020-${String(1 + (i % 12)).padStart(2, '0')}-${String(3 + i).padStart(2, '0')}`;
    return addChild('c-1a', addUser(`u-1a-${i}`, pf, pl), fn, pl, birth);
  });
  // 2C — a few children of Robert's class
  const c2c = ['Ala', 'Bartek', 'Celka'].map((fn) => addChild('c-2c', robert, fn, 'Bielak', '2019-04-04'));

  // ── fundraisers ──
  const addFundraiser = (
    f: Omit<MFundraiser, 'id' | 'accountId' | 'createdAt' | 'isBlocked' | 'status' | 'logoUrl'> & Partial<MFundraiser>,
    number: string,
  ) => {
    const id = newId('f');
    const accountId = `acc-${id}`;
    db.accounts.push({ id: accountId, type: 'FUNDRAISER', number });
    const full: MFundraiser = { id, accountId, createdAt: `${f.startDate}T08:00:00.000Z`, isBlocked: false, status: 'ACTIVE', logoUrl: null, ...f };
    db.fundraisers.push(full);
    return full;
  };

  const tx = (t: Omit<MTransaction, 'id' | 'externalIban' | 'title' | 'fundraiserId' | 'childId'> & Partial<MTransaction>) => {
    const full: MTransaction = { id: newId('tx'), externalIban: null, title: null, fundraiserId: null, childId: null, ...t };
    db.transactions.push(full);
    return full;
  };
  const userById = (id: string) => db.users.find((u) => u.id === id)!;
  /** Parent pays for a child: auto top-up from bank, then contribution (same flow as the real API). */
  const pay = (f: MFundraiser, child: MChild, amount: number, createdAt: string, payer = userById(child.parentId)) => {
    tx({
      type: 'TOP_UP',
      fromAccountId: EXTERNAL_ACCOUNT_ID,
      toAccountId: payer.walletAccountId,
      amount,
      initiatedById: payer.id,
      title: 'Przelew z rachunku bankowego',
      createdAt,
    });
    tx({
      type: 'CONTRIBUTION',
      fromAccountId: payer.walletAccountId,
      toAccountId: f.accountId,
      amount,
      fundraiserId: f.id,
      childId: child.id,
      initiatedById: payer.id,
      createdAt,
    });
  };

  const theatre = addFundraiser(
    {
      classId: 'c-3b',
      authorId: marta.id,
      title: 'Spektakl w teatrze lalek',
      goal: 'Bilety na spektakl „Calineczka” w Teatrze Arlekin',
      description: 'Wyjście całej klasy do teatru lalek, w cenie bilet i przejazd.',
      amountPerChild: 4500,
      startDate: '2026-11-16',
      endDate: '2026-12-18',
      allowPartialPayments: true,
      participantIds: c3b.map((c) => c.id),
    },
    'SM2210200000331290457781',
  );
  const partialKids = new Set(['Zofia', 'Maria']);
  const unpaidKids = new Set(['Gabriel', 'Alicja', 'Rafał', 'Celina', 'Yuki']);
  c3b.forEach((child, i) => {
    if (unpaidKids.has(child.firstName)) return;
    const day = 16 + (i % 3);
    if (partialKids.has(child.firstName)) pay(theatre, child, 2000, child.firstName === 'Zofia' ? '2026-11-20T18:42:00.000Z' : '2026-11-18T20:17:00.000Z');
    else pay(theatre, child, 4500, child.firstName === 'Adam' ? '2026-11-19T12:05:00.000Z' : `2026-11-${day}T1${i % 10}:00:00.000Z`);
  });
  tx({
    type: 'TREASURER_WITHDRAWAL',
    fromAccountId: theatre.accountId,
    toAccountId: marta.walletAccountId,
    amount: 30000,
    fundraiserId: theatre.id,
    initiatedById: marta.id,
    title: 'Zaliczka za teatr, FV 118/2026',
    createdAt: '2026-11-19T15:00:00.000Z',
  });
  tx({
    type: 'EXTERNAL_PAYOUT',
    fromAccountId: marta.walletAccountId,
    toAccountId: EXTERNAL_ACCOUNT_ID,
    amount: 30000,
    initiatedById: marta.id,
    externalIban: 'PL61109010140000071219812874',
    title: 'Teatr Arlekin — zaliczka',
    createdAt: '2026-11-19T15:30:00.000Z',
  });
  db.invoices.push({
    id: newId('inv'),
    fundraiserId: theatre.id,
    title: 'FV 118/2026 zaliczka',
    amount: 30000,
    issueDate: '2026-11-19',
    fileUrl: '/uploads/fv-118-2026.pdf',
    createdAt: '2026-11-19T15:10:00.000Z',
  });

  const gifts = addFundraiser(
    {
      classId: 'c-1a',
      authorId: krystyna.id,
      title: 'Prezenty na Mikołajki',
      goal: 'Drobne prezenty dla całej klasy',
      description: null,
      amountPerChild: 3000,
      startDate: '2026-11-20',
      endDate: '2026-12-11',
      allowPartialPayments: false,
      participantIds: [kuba.id, ...c1a.map((c) => c.id)],
    },
    'SM6110200000901244770031',
  );
  c1a.slice(0, 11).forEach((child, i) => pay(gifts, child, 3000, `2026-11-2${i % 9}T09:00:00.000Z`));

  const trip = addFundraiser(
    {
      classId: 'c-3b',
      authorId: marta.id,
      title: 'Wycieczka do Sandomierza',
      goal: 'Dwudniowa wycieczka klasowa',
      description: 'Autokar, nocleg, przewodnik i ubezpieczenie.',
      amountPerChild: 18000,
      startDate: '2026-09-15',
      endDate: '2026-12-20',
      allowPartialPayments: true,
      participantIds: c3b.map((c) => c.id),
    },
    'SM3310200000552190018842',
  );
  c3b.forEach((child, i) => pay(trip, child, 18000, `2026-10-0${1 + (i % 5)}T10:00:00.000Z`));

  const cinema = addFundraiser(
    {
      classId: 'c-3b',
      authorId: marta.id,
      title: 'Kino',
      goal: 'Seans „Mały Książę” w kinie',
      description: null,
      amountPerChild: 3000,
      startDate: '2026-10-10',
      endDate: '2026-11-20',
      allowPartialPayments: true,
      participantIds: c3b.map((c) => c.id),
    },
    'SM5010200000118844201977',
  );
  c3b.forEach((child) => pay(cinema, child, 3000, '2026-10-15T10:00:00.000Z'));
  // tickets were cheaper: treasurer spent 15 zł/child, on close the rest was refunded to payers
  tx({
    type: 'TREASURER_WITHDRAWAL',
    fromAccountId: cinema.accountId,
    toAccountId: marta.walletAccountId,
    amount: 36000,
    fundraiserId: cinema.id,
    initiatedById: marta.id,
    title: 'Bilety do kina',
    createdAt: '2026-11-15T10:00:00.000Z',
  });
  tx({
    type: 'EXTERNAL_PAYOUT',
    fromAccountId: marta.walletAccountId,
    toAccountId: EXTERNAL_ACCOUNT_ID,
    amount: 36000,
    initiatedById: marta.id,
    externalIban: 'PL61109010140000071219812874',
    title: 'Kino Bałtyk — bilety',
    createdAt: '2026-11-15T11:00:00.000Z',
  });
  c3b.forEach((child) => {
    const parent = userById(child.parentId);
    tx({
      type: 'REFUND',
      fromAccountId: cinema.accountId,
      toAccountId: parent.walletAccountId,
      amount: 1500,
      fundraiserId: cinema.id,
      childId: child.id,
      initiatedById: marta.id,
      title: 'Zwrot: kino',
      createdAt: '2026-11-22T09:00:00.000Z',
    });
  });
  cinema.status = 'CLOSED';
  // other parents already moved their refunds out; Marta keeps 15 zł in the wallet (Figma)
  c3b
    .filter((c) => c.parentId !== marta.id)
    .forEach((child) => {
      const parent = userById(child.parentId);
      tx({
        type: 'EXTERNAL_PAYOUT',
        fromAccountId: parent.walletAccountId,
        toAccountId: EXTERNAL_ACCOUNT_ID,
        amount: 1500,
        initiatedById: parent.id,
        externalIban: parent.externalIban,
        title: 'Wypłata zwrotu',
        createdAt: '2026-11-23T09:00:00.000Z',
      });
    });

  const fair = addFundraiser(
    {
      classId: 'c-2c',
      authorId: robert.id,
      title: 'Kiermasz',
      goal: 'Materiały na kiermasz świąteczny',
      description: null,
      amountPerChild: 2000,
      startDate: '2026-11-01',
      endDate: '2026-12-10',
      allowPartialPayments: true,
      participantIds: c2c.map((c) => c.id),
    },
    'SM7810200000660011223344',
  );
  c2c.forEach((child) => pay(fair, child, 2000, '2026-11-05T10:00:00.000Z'));
  tx({
    type: 'TREASURER_WITHDRAWAL',
    fromAccountId: fair.accountId,
    toAccountId: robert.walletAccountId,
    amount: 6000,
    fundraiserId: fair.id,
    initiatedById: robert.id,
    title: 'Materiały',
    createdAt: '2026-11-10T10:00:00.000Z',
  });
  fair.isBlocked = true;

  // ── chat ──
  const parents3b = [...new Set(c3b.map((c) => c.parentId))];
  const ewa = db.users.find((u) => u.firstName === 'Ewa')!;
  const jan = db.users.find((u) => u.firstName === 'Jan')!;
  const admin = userById('u-admin');
  db.conversations.push(
    { id: 'conv-3b', type: 'CLASS_GROUP', classId: 'c-3b', memberIds: parents3b, lastRead: { [marta.id]: minutesAgo(30) } },
    { id: 'conv-ewa', type: 'DIRECT', classId: null, memberIds: [marta.id, ewa.id], lastRead: { [marta.id]: minutesAgo(0) } },
    { id: 'conv-jan', type: 'DIRECT', classId: null, memberIds: [marta.id, jan.id], lastRead: { [marta.id]: minutesAgo(0) } },
    { id: 'conv-admin-marta', type: 'ADMIN_TREASURER', classId: 'c-3b', memberIds: [admin.id, marta.id], lastRead: { [marta.id]: minutesAgo(0) } },
    { id: 'conv-admin-robert', type: 'ADMIN_TREASURER', classId: 'c-2c', memberIds: [admin.id, robert.id], lastRead: {} },
  );
  db.messages.push(
    {
      id: newId('m'),
      conversationId: 'conv-3b',
      senderId: ewa.id,
      content: 'Dzień dobry, czy zaliczka za teatr została już wpłacona?',
      createdAt: minutesAgo(65),
    },
    {
      id: newId('m'),
      conversationId: 'conv-3b',
      senderId: marta.id,
      content: 'Tak, 300 zł poszło w czwartek. Faktura jest w zakładce zbiórki.',
      createdAt: minutesAgo(63),
    },
    { id: newId('m'), conversationId: 'conv-3b', senderId: jan.id, content: 'Super. Resztę za Marysię dopłacę w piątek.', createdAt: minutesAgo(10) },
    { id: newId('m'), conversationId: 'conv-3b', senderId: jan.id, content: 'Resztę dopłacę w piątek', createdAt: minutesAgo(9) },
    { id: newId('m'), conversationId: 'conv-ewa', senderId: ewa.id, content: 'Dziękuję za informację!', createdAt: minutesAgo(60 * 26) },
    { id: newId('m'), conversationId: 'conv-jan', senderId: jan.id, content: 'Dopłacę resztę w piątek', createdAt: '2026-11-21T18:00:00.000Z' },
    {
      id: newId('m'),
      conversationId: 'conv-admin-marta',
      senderId: admin.id,
      content: 'Twoje konto Skarbnika jest aktywne',
      createdAt: '2026-11-16T10:00:00.000Z',
    },
    {
      id: newId('m'),
      conversationId: 'conv-admin-marta',
      senderId: marta.id,
      content: 'Pytanie o zwrot po zamknięciu zbiórki — czy dzieje się automatycznie?',
      createdAt: minutesAgo(120),
    },
    { id: newId('m'), conversationId: 'conv-admin-robert', senderId: robert.id, content: 'Proszę o wyjaśnienie blokady', createdAt: minutesAgo(200) },
  );

  return db;
}

// ── persistence: survive page reloads in the browser (handy for demos); fresh DB in tests ──
const STORAGE_KEY = 'sm-mock-db-v2';
const canPersist = typeof window !== 'undefined' && typeof localStorage !== 'undefined' && import.meta.env.MODE !== 'test';

function load(): MockDb {
  if (canPersist) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as MockDb;
    } catch {
      /* ignore */
    }
  }
  return seed();
}

export let db: MockDb = load();

export function persist() {
  if (!canPersist) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    /* ignore */
  }
}

/** Restore the initial Figma data (used by tests and by window.__resetMockDb() in the browser). */
export function resetDb() {
  seq = 1000;
  db = seed();
  persist();
}
