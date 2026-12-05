/**
 * Money helpers. RULE: every amount in the API and in the database is an
 * INTEGER number of grosze (1 zł = 100 gr). Never use floats for money.
 */

const NBSP = ' ';

/** 108000 -> "1 080,00 zł" (always grouped, Polish decimal comma). */
export function formatPLN(grosze: number, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  const { sign = false, decimals = true } = opts;
  const negative = grosze < 0;
  const abs = Math.abs(Math.round(grosze));
  const zl = Math.floor(abs / 100);
  const gr = abs % 100;
  const grouped = String(zl).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const body = decimals ? `${grouped},${String(gr).padStart(2, '0')}` : grouped;
  const prefix = negative ? '−' : sign && grosze > 0 ? '+' : '';
  return `${prefix}${body}${NBSP}zł`;
}

/**
 * Parses user input into grosze. Accepts "35", "35,5", "35.50", "1 080,00 zł".
 * Returns null when the text is not a valid non-negative amount with max 2 decimals.
 */
export function parsePLN(input: string): number | null {
  const cleaned = input.replace(/zł/gi, '').replace(/[\s ]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [zl, gr = ''] = cleaned.split('.');
  return Number(zl) * 100 + Number(gr.padEnd(2, '0'));
}

/** 4500 -> "45,00" — value for an <input> without the currency suffix. */
export function toInputValue(grosze: number): string {
  return formatPLN(grosze).replace(`${NBSP}zł`, '').replace(new RegExp(NBSP, 'g'), ' ');
}
