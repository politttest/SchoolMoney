// Generuje fikcyjny, ale poprawny (suma kontrolna mod 97) polski IBAN.
// Format: PL + 2 cyfry kontrolne + 8 cyfr "banku" + 16 cyfr numeru konta.
const BANK_CODE = '99990000'; // fikcyjny bank SchoolMoney

export function generateIban(): string {
  const accountPart = Array.from({ length: 16 }, () => Math.floor(Math.random() * 10)).join('');
  const bban = BANK_CODE + accountPart;
  // P = 25, L = 21, cyfry kontrolne tymczasowo 00
  const remainder = BigInt(bban + '252100') % 97n;
  const check = (98n - remainder).toString().padStart(2, '0');
  return `PL${check}${bban}`;
}
