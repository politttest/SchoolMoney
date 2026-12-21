"""Money helpers — Python port of shared/src/money.ts. Amounts are always integer grosze."""

NBSP = ' '


def format_pln(grosze: int, *, sign: bool = False, decimals: bool = True) -> str:
    """108000 -> "1 080,00 zł" (non-breaking spaces, Polish decimal comma), same as formatPLN()."""
    negative = grosze < 0
    absolute = abs(round(grosze))
    zl, gr = divmod(absolute, 100)
    grouped = f'{zl:,}'.replace(',', NBSP)
    body = f'{grouped},{gr:02d}' if decimals else grouped
    prefix = '−' if negative else ('+' if sign and grosze > 0 else '')
    return f'{prefix}{body}{NBSP}zł'
