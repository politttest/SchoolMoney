# Business rules

Implemented in the mock (`client/src/mocks/handlers.ts`, `selectors.ts`). The backend must behave identically.
Source requirements: the PAW 2026/27 assignment (SchoolMoney).

## Roles & visibility

- Roles in DB: `PARENT`, `ADMIN`. "Skarbnik" (treasurer) is **not** a role — a parent is treasurer of a class when `classes.treasurer_id = user.id`. One parent can be treasurer of some classes and an ordinary parent in others.
- A user **sees a class** if they are its treasurer or have a child with an `ACTIVE` enrolment in it. They see all fundraisers of the classes they see (including closed ones), and their participants, payments and invoices (transparency requirement).
- Admin sees everything in the admin panel but does not use the parent screens (frontend redirects admin to `/admin`).
- Blocked users cannot log in nor call any endpoint (`403 ACCOUNT_BLOCKED`).

## Accounts & numbers

- Every parent has exactly one wallet account (`accounts.type = PARENT`), created at registration.
- Every fundraiser has its own account (`type = FUNDRAISER`), created with the fundraiser.
- One system account `EXTERNAL_WORLD` (seeded) is the source of all top-ups and the target of all external payouts. It is the only account allowed to have a negative balance.
- Internal account numbers: `generateInternalAccountNumber()` from `@schoolmoney/shared` → `SM` + 2 check digits + `1020` + 16 digits (24 chars, unique). Re-generate on unique collision.
- External account numbers (parents' banks, payout targets): real IBAN validated by `ibanSchema` (mod-97; PL = 28 chars). Stored normalized (no spaces, upper-case).

## Ledger

- Balances change **only** through `transactions` rows: `{type, from_account_id, to_account_id, amount > 0, fundraiser_id?, child_id?, initiated_by, title?, external_iban?}`.
- `accounts.balance` is a cached value: update both affected balances **in the same DB transaction** as the insert (`ledger.transfer()` in `server/api/ledger.py`: `transaction.atomic()` + `SELECT … FOR UPDATE` on both accounts). The DB `CHECK (balance >= 0 OR type = 'EXTERNAL_WORLD')` is the last line of defence → map its violation to `422 INSUFFICIENT_FUNDS`.

| Type | From → To | Created by |
|---|---|---|
| `TOP_UP` | EXTERNAL_WORLD → parent wallet | top-up, or automatically during payment |
| `CONTRIBUTION` | parent wallet → fundraiser | payment for a child |
| `CONTRIBUTION_WITHDRAWAL` | fundraiser → parent wallet | parent withdraws own payment |
| `TREASURER_WITHDRAWAL` | fundraiser → treasurer wallet | treasurer takes money out during the fundraiser |
| `TREASURER_DEPOSIT` | treasurer wallet → fundraiser | treasurer returns money |
| `REFUND` | fundraiser → payer wallet | closing a fundraiser |
| `EXTERNAL_PAYOUT` | wallet → EXTERNAL_WORLD (+ `external_iban`) | payout to a bank account — the only way money leaves |

## Fundraisers

- Created only by the treasurer of the class (`403` otherwise). Fields per `createFundraiserSchema`: title, goal, description?, logoUrl?, amountPerChild (grosze), startDate, endDate ≥ startDate, allowPartialPayments (default true).
- **Dates cannot be in the past** ("today" = the Polish date, `warsawToday()`): a new fundraiser starts today or later (`fieldErrors.startDate = "Data rozpoczęcia nie może być w przeszłości"`). When editing, the end date cannot be in the past (`fieldErrors.endDate = "Data zakończenia nie może być w przeszłości"`); the start date of a running fundraiser may stay as it was, but a changed start date cannot be in the past. Shared helper: `fundraiserDatesIssue(values, originalStartDate?)`.
- **Participants** = snapshot of the class's `ACTIVE` children at creation time (`fundraiser_children`). Children who join later are not added.
- Per child: `paid = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL` (for that fundraiser + child). Status: `PAID` if paid ≥ amountPerChild, `PARTIAL` if > 0, else `UNPAID`.
- Totals (`FundraiserDetail`): `goalTotal = amountPerChild × participants`, `totalPaidIn = Σ paid`, `totalWithdrawn = Σ TREASURER_WITHDRAWAL − Σ TREASURER_DEPOSIT`, `balance` = fundraiser account balance, `missing = max(0, goalTotal − totalPaidIn)`. See `fundraiserTotals()` in selectors.ts.
- Only the **author** can edit, withdraw, deposit, add invoices and close (`canManage` in DTO).
- Editing/closing/paying/withdrawing on a `CLOSED` or admin-blocked fundraiser → `422 FUNDRAISER_CLOSED`.

## Payment (`POST /fundraisers/:id/payments`, also `pay-all`)

1. Child must be a participant (`400`, `fieldErrors.childId`). Any member of the class may pay for **any** participating child (not only their own).
2. `remaining = amountPerChild − paid`; if `remaining ≤ 0` → `409 CONFLICT`.
3. `amount > remaining` → `400` + `fieldErrors.amount = "Maksymalnie <remaining>"`.
4. If `allowPartialPayments = false` and `amount ≠ remaining` → `400` + `fieldErrors.amount = "Wpłać pełną kwotę"`.
5. Funds: take `fromWallet = min(walletBalance, amount)`; `fromBank = amount − fromWallet`. If `fromBank > 0`: user without external IBAN → `422 NO_BANK_ACCOUNT`; otherwise insert `TOP_UP` (EXTERNAL_WORLD → wallet, `fromBank`) first.
6. Insert `CONTRIBUTION` (wallet → fundraiser, `amount`, `child_id`, `initiated_by = payer`).
7. Return `PaymentResult { paidAmount, fromWallet, fromBank, walletBalance }`. All steps in one DB transaction.

**`pay-all` is all-or-nothing:** compute the whole batch first (every own child × ACTIVE non-blocked fundraiser with `remaining > 0`); if `total > wallet` and the user has no external IBAN → `422 NO_BANK_ACCOUNT` **before** any transaction is inserted. Run the whole batch in **one** DB transaction — a failure rolls back every payment of the batch. The frontend shows a confirmation with the wallet/bank split before calling it (`PayAllModal`).

## Withdrawing a payment (parent)

A parent can withdraw only what **they** paid for that child in that fundraiser (`Σ own CONTRIBUTION − Σ own CONTRIBUTION_WITHDRAWAL`), whole amount at once → `CONTRIBUTION_WITHDRAWAL` to their wallet. Nothing to withdraw → `409`.

## Treasurer money operations

- Withdraw: `amount ≤ fundraiser balance`, else `422 INSUFFICIENT_FUNDS` + `fieldErrors.amount = "Saldo zbiórki: <balance>"`. Requires `title`. Money goes to the treasurer's wallet.
- Deposit: `amount ≤ treasurer wallet`, else `422` + `fieldErrors.amount = "W Portfelu: <balance>"`.
- Invoices (`invoiceSchema`: title, amount, issueDate, fileUrl — all required) are visible to every member of the class.

## Closing a fundraiser

Refund the whole remaining balance to payers **proportionally** to their net contributions (`Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL` per `initiated_by`). Each share = `floor(balance × paid / totalPaid)`; the last payer gets the remainder so the account ends at exactly 0. One `REFUND` per payer, then `status = CLOSED`, `closed_at = now()`.

## Classes & enrolment

- Invite code format `^[A-Z0-9]{1,4}-[A-Z0-9]{4}$` (e.g. `3B-K7QX`); only one active code per class (`class_invite_codes.is_active`); regenerating deactivates the previous one.
- Joining by code creates `PENDING` enrolment; treasurer approves (→ `ACTIVE`, parent added to class group chat) or rejects (→ `REMOVED`). Treasurer's own child → `ACTIVE` immediately.
- A child can have at most one `ACTIVE` enrolment. Leaving / removal sets `REMOVED` (history stays).
- A child with any transaction cannot be deleted (`409`).

## Wallet

- Top-up requires an external IBAN (`422 NO_BANK_ACCOUNT`).
- Payout: `amount ≤ wallet balance` else `422` + `fieldErrors.amount = "Dostępne: <balance>"`; target IBAN from the form (`payoutSchema`).

## Admin

- Can block/unblock users (not admins) and fundraisers; every action stored in `admin_actions` with the optional reason.
- Alerts: fundraiser with a `TREASURER_WITHDRAWAL` but no invoice → "Wypłata bez faktury"; each blocked user → "Zablokowane".
- Stats: `totalFunds` = Σ balances of all non-EXTERNAL accounts; `users` = number of parents; `treasurers` = distinct class treasurers; `activeFundraisers` = ACTIVE & not blocked.
