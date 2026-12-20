"""Demo data — a port of client/src/mocks/db.ts (seed()), so the real app looks like the Figma mockups.

Runs on every container start but only seeds an empty database. Every money movement goes through
ledger.transfer(), so cached balances always equal the ledger.

    python manage.py seed
"""
import unicodedata
from datetime import date, datetime, timedelta, timezone

from django.core.management.base import BaseCommand
from django.db import transaction

from api.auth import hash_password
from api.ledger import transfer
from api.models import (
    Account,
    AccountType,
    Child,
    ClassEnrollment,
    ClassInviteCode,
    Conversation,
    ConversationMember,
    ConversationType,
    EnrollmentStatus,
    ExternalBankAccount,
    Fundraiser,
    FundraiserChild,
    FundraiserStatus,
    Invoice,
    Message,
    SchoolClass,
    TransactionType,
    User,
    UserRole,
)

DEMO_PASSWORD = 'password123'
DEFAULT_IBAN = 'PL10114020040000360275310042'
PAYOUT_IBAN = 'PL61109010140000071219812874'


def ts(value: str) -> datetime:
    """'2026-11-19T15:00:00.000Z' -> aware datetime (UTC)."""
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def email_from_name(first: str, last: str) -> str:
    """Same as the mock: lower case, strip Polish diacritics, 'ł' -> 'l'."""
    text = unicodedata.normalize('NFD', f'{first}.{last}'.lower())
    text = ''.join(ch for ch in text if not ('̀' <= ch <= 'ͯ'))
    return text.replace('ł', 'l') + '@example.com'


class Seeder:
    def __init__(self) -> None:
        self.password_hash = hash_password(DEMO_PASSWORD)
        self.acc_no = 0
        self.now = datetime.now(timezone.utc)
        self.external = Account.objects.create(type=AccountType.EXTERNAL_WORLD, number='EXTERNAL')

    def minutes_ago(self, minutes: int) -> datetime:
        return self.now - timedelta(minutes=minutes)

    # ── people ──

    def add_user(self, first: str, last: str, *, email: str | None = None, role: str = UserRole.PARENT,
                 is_blocked: bool = False, phone: str | None = None, iban: str | None = DEFAULT_IBAN) -> User:
        self.acc_no += 1
        n = self.acc_no
        user = User.objects.create(
            email=email or email_from_name(first, last),
            password_hash=self.password_hash,
            first_name=first,
            last_name=last,
            phone=phone,
            role=role,
            is_blocked=is_blocked,
        )
        # Fixed, readable wallet numbers like in the mock.
        Account.objects.create(
            type=AccountType.PARENT,
            user=user,
            number=f'SM{10 + n:02d}10200000{77413390 + n * 7919:08d}{2214 + n:04d}',
        )
        if iban:
            ExternalBankAccount.objects.create(user=user, iban=iban)
        return user

    # ── classes & children ──

    def add_class(self, name: str, school: str, treasurer: User, code: str, expires: date | None) -> SchoolClass:
        cls = SchoolClass.objects.create(name=name, school_name=school, school_year='2026/27', treasurer=treasurer)
        ClassInviteCode.objects.create(
            school_class=cls,
            code=code,
            expires_at=datetime(expires.year, expires.month, expires.day, 23, 59, 59, tzinfo=timezone.utc) if expires else None,
        )
        return cls

    def add_child(self, cls: SchoolClass, parent: User, first: str, last: str, birth: str,
                  status: str = EnrollmentStatus.ACTIVE, requested: str = '2026-09-02T08:00:00.000Z') -> Child:
        child = Child.objects.create(parent=parent, first_name=first, last_name=last, birth_date=date.fromisoformat(birth))
        ClassEnrollment.objects.create(
            child=child,
            school_class=cls,
            status=status,
            requested_at=ts(requested),
            approved_at=ts(requested) if status == EnrollmentStatus.ACTIVE else None,
        )
        return child

    # ── fundraisers & money ──

    def add_fundraiser(self, cls: SchoolClass, author: User, number: str, participants: list[Child], **fields) -> Fundraiser:
        account = Account.objects.create(type=AccountType.FUNDRAISER, number=number)
        start = fields['start_date']
        f = Fundraiser.objects.create(
            school_class=cls,
            author=author,
            account=account,
            created_at=ts(f'{start}T08:00:00.000Z'),
            start_date=date.fromisoformat(start),
            end_date=date.fromisoformat(fields.pop('end_date')),
            **{k: v for k, v in fields.items() if k != 'start_date'},
        )
        FundraiserChild.objects.bulk_create([FundraiserChild(fundraiser=f, child=c) for c in participants])
        return f

    def pay(self, f: Fundraiser, child: Child, amount: int, created_at: str, payer: User | None = None) -> None:
        """Parent pays for a child: top-up from the bank, then the contribution (same flow as the real API)."""
        payer = payer or child.parent
        when = ts(created_at)
        transfer(type=TransactionType.TOP_UP, from_account=self.external, to_account=payer.account, amount=amount,
                 initiated_by=payer, title='Przelew z rachunku bankowego', created_at=when)
        transfer(type=TransactionType.CONTRIBUTION, from_account=payer.account, to_account=f.account, amount=amount,
                 initiated_by=payer, fundraiser=f, child=child, created_at=when)

    def payout(self, user: User, amount: int, iban: str, title: str, created_at: str) -> None:
        transfer(type=TransactionType.EXTERNAL_PAYOUT, from_account=user.account, to_account=self.external, amount=amount,
                 initiated_by=user, external_iban=iban, title=title, created_at=ts(created_at))

    def withdraw(self, f: Fundraiser, amount: int, title: str, created_at: str) -> None:
        transfer(type=TransactionType.TREASURER_WITHDRAWAL, from_account=f.account, to_account=f.author.account,
                 amount=amount, fundraiser=f, initiated_by=f.author, title=title, created_at=ts(created_at))

    # ── chat ──

    def add_conversation(self, type: str, members: list[User], cls: SchoolClass | None = None,
                         last_read: dict | None = None) -> Conversation:
        conv = Conversation.objects.create(type=type, school_class=cls)
        last_read = last_read or {}
        ConversationMember.objects.bulk_create(
            [ConversationMember(conversation=conv, user=u, last_read_at=last_read.get(u.id)) for u in members]
        )
        return conv

    def run(self) -> None:
        # ── people (from Figma) ──
        marta = self.add_user('Marta', 'Nowak', phone='+48500000000', iban='PL05109010140000712198004821')
        Account.objects.filter(user=marta).update(number='SM4710200000774133902214')
        admin = self.add_user('Administrator', 'Systemu', role=UserRole.ADMIN, email='admin@schoolmoney.pl', iban=None)
        robert = self.add_user('Robert', 'Bielak', is_blocked=True, email='r.bielak@example.com')
        krystyna = self.add_user('Krystyna', 'Lis')
        tomasz = self.add_user('Tomasz', 'Pawlak')
        kinga = self.add_user('Kinga', 'Sikora', email='kinga.s@example.com')

        # ── classes ──
        c3b = self.add_class('3B', 'Szkoła Podstawowa nr 12 w Łodzi', marta, '3B-K7QX', date(2026, 12, 31))
        c1a = self.add_class('1A', 'Szkoła Podstawowa nr 12 w Łodzi', krystyna, '1A-M2PD', None)
        c2c = self.add_class('2C', 'Szkoła Podstawowa nr 5 w Łodzi', robert, '2C-R8TB', None)

        # 3B — 24 children, initials exactly like the Figma tile grid (parent first name; None = Marta)
        kids_3b = [
            ('Zofia', 'Nowak', '2018-03-14', None),
            ('Adam', 'Kaczmarek', '2018-07-02', 'Ewa'),
            ('Blanka', 'Wójcik', '2018-11-29', 'Paweł'),
            ('Michał', 'Pawłowski', '2018-05-10', 'Olga'),
            ('Julia', 'Lis', '2018-02-21', 'Kamil'),
            ('Oskar', 'Sowa', '2018-08-08', 'Beata'),
            ('Hanna', 'Dąbrowska', '2018-01-30', 'Piotr'),
            ('Filip', 'Mazur', '2018-06-17', 'Iwona'),
            ('Lena', 'Zając', '2018-04-04', 'Marek'),
            ('Igor', 'Kowal', '2018-09-12', 'Agata'),
            ('Tymon', 'Grabowski', '2018-10-05', 'Rafał'),
            ('Natalia', 'Czarnecka', '2018-12-01', 'Monika'),
            ('Wiktor', 'Baran', '2018-03-27', 'Łukasz'),
            ('Emilia', 'Rutkowska', '2018-07-19', 'Joanna'),
            ('Kacper', 'Jankowski', '2018-05-23', 'Marcin'),
            ('Pola', 'Adamczyk', '2018-02-11', 'Dorota'),
            ('Dawid', 'Rogalski', '2018-08-30', 'Sławomir'),
            ('Maria', 'Tomczak', '2018-01-08', 'Jan'),
            ('Szymon', 'Wróbel', '2018-11-11', 'Edyta'),
            ('Gabriel', 'Hajduk', '2018-05-21', 'Anna'),
            ('Alicja', 'Olszewska', '2018-09-26', 'Grzegorz'),
            ('Rafał', 'Fijałkowski', '2018-06-06', 'Magda'),
            ('Celina', 'Lewandowska', '2018-04-15', 'Tomasz'),
            ('Yuki', 'Urban', '2018-10-28', 'Kenji'),
        ]
        special_emails = {'Ewa': 'ewa.k@example.com', 'Jan': 'jan.t@example.com', 'Anna': 'anna.h@example.com'}
        children_3b: list[Child] = []
        for first, last, birth, parent_first in kids_3b:
            if parent_first is None:
                parent = marta
            else:
                if parent_first in ('Ewa', 'Anna'):
                    parent_last = last
                elif last.endswith('ska'):
                    parent_last = last[:-3] + 'ski'
                elif last.endswith('cka'):
                    parent_last = last[:-3] + 'cki'
                else:
                    parent_last = last
                # Demo: Anna has no bank account (NO_BANK_ACCOUNT scenario), like the mock.
                iban = None if parent_first == 'Anna' else DEFAULT_IBAN
                parent = self.add_user(parent_first, parent_last, email=special_emails.get(parent_first), iban=iban)
            children_3b.append(self.add_child(c3b, parent, first, last, birth))

        # pending requests (Figma: "Czekają na potwierdzenie")
        self.add_child(c3b, tomasz, 'Lena', 'Pawlak', '2018-06-01', EnrollmentStatus.PENDING, '2026-11-22T10:00:00.000Z')
        self.add_child(c3b, kinga, 'Igor', 'Sikora', '2018-03-03', EnrollmentStatus.PENDING, '2026-11-21T10:00:00.000Z')

        # 1A — Kuba (Marta's son) + 21 others
        kuba = self.add_child(c1a, marta, 'Jakub', 'Nowak', '2020-09-30')
        names_1a = ['Ola', 'Staś', 'Nina', 'Antek', 'Zuzia', 'Leon', 'Maja', 'Franek', 'Hela', 'Ignacy', 'Lilka',
                    'Bruno', 'Tosia', 'Janek', 'Iga', 'Borys', 'Ida', 'Kuba', 'Mila', 'Olek', 'Ewka']
        # Every child has its own family; Krystyna (treasurer) is the parent of Ola only.
        parents_1a = [
            ('Agnieszka', 'Kos'), ('Bartosz', 'Mróz'), ('Daria', 'Bąk'), ('Emil', 'Wilk'), ('Fabian', 'Kruk'),
            ('Grażyna', 'Zięba'), ('Henryk', 'Gil'), ('Irena', 'Kania'), ('Jacek', 'Dudek'), ('Karolina', 'Szpak'),
            ('Leszek', 'Czapla'), ('Małgorzata', 'Jeż'), ('Norbert', 'Ryś'), ('Oliwia', 'Żuraw'), ('Patryk', 'Grzyb'),
            ('Renata', 'Pająk'), ('Sebastian', 'Słowik'), ('Teresa', 'Ptak'), ('Wojciech', 'Socha'), ('Zenon', 'Kot'),
        ]
        children_1a = [self.add_child(c1a, krystyna, names_1a[0], 'Lis', '2020-05-15')]
        for i, name in enumerate(names_1a[1:], start=1):
            parent_first, parent_last = parents_1a[i - 1]
            birth = f'2020-{1 + i % 12:02d}-{3 + i:02d}'
            children_1a.append(self.add_child(c1a, self.add_user(parent_first, parent_last), name, parent_last, birth))
        # 2C — a few children of Robert's class
        children_2c = [self.add_child(c2c, robert, name, 'Bielak', '2019-04-04') for name in ('Ala', 'Bartek', 'Celka')]

        # ── fundraisers ──
        theatre = self.add_fundraiser(
            c3b, marta, 'SM2210200000331290457781', children_3b,
            title='Spektakl w teatrze lalek',
            goal='Bilety na spektakl „Calineczka” w Teatrze Arlekin',
            description='Wyjście całej klasy do teatru lalek, w cenie bilet i przejazd.',
            amount_per_child=4500, start_date='2026-11-16', end_date='2026-12-18', allow_partial_payments=True,
        )
        partial_kids = {'Zofia', 'Maria'}
        unpaid_kids = {'Gabriel', 'Alicja', 'Rafał', 'Celina', 'Yuki'}
        for i, child in enumerate(children_3b):
            if child.first_name in unpaid_kids:
                continue
            day = 16 + (i % 3)
            if child.first_name in partial_kids:
                when = '2026-11-20T18:42:00.000Z' if child.first_name == 'Zofia' else '2026-11-18T20:17:00.000Z'
                self.pay(theatre, child, 2000, when)
            else:
                when = '2026-11-19T12:05:00.000Z' if child.first_name == 'Adam' else f'2026-11-{day}T1{i % 10}:00:00.000Z'
                self.pay(theatre, child, 4500, when)
        self.withdraw(theatre, 30000, 'Zaliczka za teatr, FV 118/2026', '2026-11-19T15:00:00.000Z')
        self.payout(marta, 30000, PAYOUT_IBAN, 'Teatr Arlekin — zaliczka', '2026-11-19T15:30:00.000Z')
        Invoice.objects.create(
            fundraiser=theatre, uploaded_by=marta, title='FV 118/2026 zaliczka', amount=30000,
            issue_date=date(2026, 11, 19), file_url='/uploads/fv-118-2026.pdf', created_at=ts('2026-11-19T15:10:00.000Z'),
        )

        gifts = self.add_fundraiser(
            c1a, krystyna, 'SM6110200000901244770031', [kuba, *children_1a],
            title='Prezenty na Mikołajki', goal='Drobne prezenty dla całej klasy', description=None,
            amount_per_child=3000, start_date='2026-11-20', end_date='2026-12-11', allow_partial_payments=False,
        )
        for i, child in enumerate(children_1a[:11]):
            self.pay(gifts, child, 3000, f'2026-11-2{i % 9}T09:00:00.000Z')

        trip = self.add_fundraiser(
            c3b, marta, 'SM3310200000552190018842', children_3b,
            title='Wycieczka do Sandomierza', goal='Dwudniowa wycieczka klasowa',
            description='Autokar, nocleg, przewodnik i ubezpieczenie.',
            amount_per_child=18000, start_date='2026-09-15', end_date='2026-12-20', allow_partial_payments=True,
        )
        for i, child in enumerate(children_3b):
            self.pay(trip, child, 18000, f'2026-10-0{1 + i % 5}T10:00:00.000Z')

        cinema = self.add_fundraiser(
            c3b, marta, 'SM5010200000118844201977', children_3b,
            title='Kino', goal='Seans „Mały Książę” w kinie', description=None,
            amount_per_child=3000, start_date='2026-10-10', end_date='2026-11-20', allow_partial_payments=True,
        )
        for child in children_3b:
            self.pay(cinema, child, 3000, '2026-10-15T10:00:00.000Z')
        # tickets were cheaper: treasurer spent 15 zł/child, on close the rest was refunded to payers
        self.withdraw(cinema, 36000, 'Bilety do kina', '2026-11-15T10:00:00.000Z')
        self.payout(marta, 36000, PAYOUT_IBAN, 'Kino Bałtyk — bilety', '2026-11-15T11:00:00.000Z')
        for child in children_3b:
            transfer(type=TransactionType.REFUND, from_account=cinema.account, to_account=child.parent.account,
                     amount=1500, fundraiser=cinema, child=child, initiated_by=marta, title='Zwrot: kino',
                     created_at=ts('2026-11-22T09:00:00.000Z'))
        cinema.status = FundraiserStatus.CLOSED
        cinema.closed_at = ts('2026-11-22T09:00:00.000Z')
        cinema.save(update_fields=['status', 'closed_at'])
        # other parents already moved their refunds out; Marta keeps 15 zł in the wallet (Figma)
        for child in children_3b:
            if child.parent_id != marta.id:
                self.payout(child.parent, 1500, DEFAULT_IBAN, 'Wypłata zwrotu', '2026-11-23T09:00:00.000Z')

        fair = self.add_fundraiser(
            c2c, robert, 'SM7810200000660011223344', children_2c,
            title='Kiermasz', goal='Materiały na kiermasz świąteczny', description=None,
            amount_per_child=2000, start_date='2026-11-01', end_date='2026-12-10', allow_partial_payments=True,
        )
        for child in children_2c:
            self.pay(fair, child, 2000, '2026-11-05T10:00:00.000Z')
        self.withdraw(fair, 6000, 'Materiały', '2026-11-10T10:00:00.000Z')
        fair.is_blocked = True
        fair.save(update_fields=['is_blocked'])

        # ── chat ──
        parents_3b = list(dict.fromkeys(child.parent for child in children_3b))
        ewa = User.objects.get(email='ewa.k@example.com')
        jan = User.objects.get(email='jan.t@example.com')
        conv_3b = self.add_conversation(ConversationType.CLASS_GROUP, parents_3b, c3b, {marta.id: self.minutes_ago(30)})
        conv_ewa = self.add_conversation(ConversationType.DIRECT, [marta, ewa], None, {marta.id: self.now})
        conv_jan = self.add_conversation(ConversationType.DIRECT, [marta, jan], None, {marta.id: self.now})
        conv_admin_marta = self.add_conversation(ConversationType.ADMIN_TREASURER, [admin, marta], c3b, {marta.id: self.now})
        conv_admin_robert = self.add_conversation(ConversationType.ADMIN_TREASURER, [admin, robert], c2c)

        messages = [
            (conv_3b, ewa, 'Dzień dobry, czy zaliczka za teatr została już wpłacona?', self.minutes_ago(65)),
            (conv_3b, marta, 'Tak, 300 zł poszło w czwartek. Faktura jest w zakładce zbiórki.', self.minutes_ago(63)),
            (conv_3b, jan, 'Super. Resztę za Marysię dopłacę w piątek.', self.minutes_ago(10)),
            (conv_3b, jan, 'Resztę dopłacę w piątek', self.minutes_ago(9)),
            (conv_ewa, ewa, 'Dziękuję za informację!', self.minutes_ago(60 * 26)),
            (conv_jan, jan, 'Dopłacę resztę w piątek', ts('2026-11-21T18:00:00.000Z')),
            (conv_admin_marta, admin, 'Twoje konto Skarbnika jest aktywne', ts('2026-11-16T10:00:00.000Z')),
            (conv_admin_marta, marta, 'Pytanie o zwrot po zamknięciu zbiórki — czy dzieje się automatycznie?', self.minutes_ago(120)),
            (conv_admin_robert, robert, 'Proszę o wyjaśnienie blokady', self.minutes_ago(200)),
        ]
        Message.objects.bulk_create(
            [Message(conversation=c, sender=s, content=text, created_at=when) for c, s, text, when in messages]
        )


class Command(BaseCommand):
    help = 'Seeds demo data (only when the database is empty).'

    def handle(self, *args, **options):
        if User.objects.exists():
            self.stdout.write('Seed: database already has data, skipping.')
            return
        with transaction.atomic():
            Seeder().run()
        self.stdout.write(self.style.SUCCESS(f'Seed: done ({User.objects.count()} users). Password for all: {DEMO_PASSWORD}'))
