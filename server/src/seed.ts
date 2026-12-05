// Dane testowe. Uruchamiane przy każdym starcie kontenera, ale tylko gdy baza jest pusta.
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { generateIban } from './iban';

async function main() {
  if ((await prisma.user.count()) > 0) {
    console.log('Seed: baza już zawiera dane, pomijam.');
    return;
  }

  const passwordHash = await bcrypt.hash('password123', 10);

  await prisma.$transaction(async (tx) => {
    // Konto systemowe "świat zewnętrzny" — źródło zasileń i cel wypłat zewnętrznych
    const external = await tx.account.create({
      data: { type: 'EXTERNAL_WORLD', number: 'PL00000000000000000000000000' },
    });

    await tx.user.create({
      data: { email: 'admin@schoolmoney.pl', passwordHash, firstName: 'Admin', lastName: 'Systemu', role: 'ADMIN' },
    });

    const anna = await tx.user.create({
      data: {
        email: 'anna@example.com',
        passwordHash,
        firstName: 'Anna',
        lastName: 'Kowalska',
        account: { create: { type: 'PARENT', number: generateIban() } },
      },
      include: { account: true },
    });

    const piotr = await tx.user.create({
      data: {
        email: 'piotr@example.com',
        passwordHash,
        firstName: 'Piotr',
        lastName: 'Nowak',
        account: { create: { type: 'PARENT', number: generateIban() } },
        externalBankAccounts: { create: { iban: 'PL61109010140000071219812874', label: 'Moje konto w banku' } },
      },
      include: { account: true },
    });

    // Klasa — Anna jest skarbnikiem
    const klasa = await tx.schoolClass.create({
      data: {
        name: '3B',
        schoolName: 'Szkoła Podstawowa nr 1',
        schoolYear: '2026/27',
        treasurerId: anna.id,
        inviteCodes: { create: { code: 'ABC12345' } },
      },
      include: { inviteCodes: true },
    });

    const zosia = await tx.child.create({
      data: { parentId: anna.id, firstName: 'Zosia', lastName: 'Kowalska', birthDate: new Date('2018-04-12') },
    });
    const kuba = await tx.child.create({
      data: { parentId: piotr.id, firstName: 'Kuba', lastName: 'Nowak', birthDate: new Date('2018-09-03') },
    });

    for (const child of [zosia, kuba]) {
      await tx.classEnrollment.create({
        data: {
          childId: child.id,
          classId: klasa.id,
          inviteCodeId: klasa.inviteCodes[0].id,
          status: 'ACTIVE',
          approvedAt: new Date(),
        },
      });
    }

    // Zbiórka z osobnym kontem
    const fundraiserAccount = await tx.account.create({
      data: { type: 'FUNDRAISER', number: generateIban() },
    });
    const zbiorka = await tx.fundraiser.create({
      data: {
        classId: klasa.id,
        authorId: anna.id,
        accountId: fundraiserAccount.id,
        title: 'Wyjście do teatru',
        goal: 'Bilety na spektakl "Calineczka"',
        description: 'Wyjście całej klasy do teatru lalek.',
        amountPerChild: 4500n, // 45,00 zł
        startDate: new Date('2026-11-25'),
        endDate: new Date('2026-12-15'),
        participants: { create: [{ childId: zosia.id }, { childId: kuba.id }] },
      },
    });

    // Piotr zasila konto 100 zł i płaci 45 zł za Kubę
    await tx.transaction.create({
      data: {
        type: 'TOP_UP',
        fromAccountId: external.id,
        toAccountId: piotr.account!.id,
        amount: 10000n,
        initiatedById: piotr.id,
        title: 'Zasilenie konta',
      },
    });
    await tx.transaction.create({
      data: {
        type: 'CONTRIBUTION',
        fromAccountId: piotr.account!.id,
        toAccountId: zbiorka.accountId,
        amount: 4500n,
        fundraiserId: zbiorka.id,
        childId: kuba.id,
        initiatedById: piotr.id,
        title: 'Wpłata za Kubę',
      },
    });
    await tx.account.update({ where: { id: external.id }, data: { balance: -10000n } });
    await tx.account.update({ where: { id: piotr.account!.id }, data: { balance: 5500n } });
    await tx.account.update({ where: { id: zbiorka.accountId }, data: { balance: 4500n } });

    // Czat klasy
    await tx.conversation.create({
      data: {
        type: 'CLASS_GROUP',
        classId: klasa.id,
        members: { create: [{ userId: anna.id }, { userId: piotr.id }] },
        messages: { create: { senderId: anna.id, content: 'Dzień dobry! Zbiórka na teatr wystartowała.' } },
      },
    });
  });

  console.log('Seed: dane testowe dodane.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
