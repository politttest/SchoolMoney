/**
 * IBAN helpers.
 * - External accounts (user's real bank) are validated as real IBANs (e.g. PL + 26 digits).
 * - Internal SchoolMoney accounts (wallet, fundraiser) use the fictional prefix "SM"
 *   + 2 check digits + 20 digits, e.g. "SM87 1020 0000 3312 9045 7781" (see Figma).
 */

export function normalizeIban(value: string): string {
  return value.replace(/[\s -]/g, '').toUpperCase();
}

/** "PL61109010140000071219812874" -> "PL61 1090 1014 0000 0712 1981 2874" */
export function formatIban(value: string): string {
  return normalizeIban(value).replace(/(.{4})(?=.)/g, '$1 ');
}

/** Last 4 digits, used as "•••• 4821" in the UI. */
export function ibanLast4(value: string): string {
  return normalizeIban(value).slice(-4);
}

function mod97(numeric: string): number {
  let remainder = 0;
  for (const ch of numeric) remainder = (remainder * 10 + Number(ch)) % 97;
  return remainder;
}

function toNumeric(iban: string): string {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  return rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
}

/** ISO 13616 check (mod 97 === 1). Polish IBANs must have exactly 28 characters. */
export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  if (iban.startsWith('PL') && iban.length !== 28) return false;
  return mod97(toNumeric(iban)) === 1;
}

/** Generates a valid internal account number "SM" + check + 20 digits. Use on the server. */
export function generateInternalAccountNumber(random: () => number = Math.random): string {
  const bban = '1020' + Array.from({ length: 16 }, () => Math.floor(random() * 10)).join('');
  const check = 98 - mod97(toNumeric(`SM00${bban}`));
  return `SM${String(check).padStart(2, '0')}${bban}`;
}
