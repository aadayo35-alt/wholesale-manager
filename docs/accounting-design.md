# Accounting design (Step 1)

This is the design of the double-entry accounting of the shop. The owner has
**approved** it, and the core of it (Step 2 of section 11) is **built and
running**: the tables, the chart of accounts, the opening balances, the
backfill of the existing records and the proof.

## 1. The tables that are added

```
Account
  id, code (unique), name, type, isCash, isBank, isActive,
  openingBalance, createdAt, updatedAt
  type: ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE | INVENTORY

JournalEntry
  id, number (unique), date, memo, sourceType, sourceId,
  reversedByEntryId?, createdById?, createdAt
  sourceType: OPENING | SALE | PURCHASE | PAYMENT | SALE_RETURN |
              PURCHASE_RETURN | ADJUSTMENT | EXPENSE | SALARY | RENT |
              DEPOSIT | WITHDRAWAL | DAY_CLOSE | REVERSAL

JournalLine
  id, entryId, accountId, partyId?, debit, credit, memo
```

Every entry has at least two lines and the sum of the debits is always equal
to the sum of the credits. The posting code refuses an entry that does not
balance.

`JournalLine.partyId` is what makes the khata of a customer or a supplier a
**view of the same rows** and not a second set of postings. This is how
double counting is prevented:

- a line of a customer has `partyId = <customer>` and the account
  `1100 Customer Receivables`,
- a line of a supplier has `partyId = <supplier>` and the account
  `1500 Supplier Payables`,
- the balance of the control account is the sum of the lines that carry that
  account - party by party it is the same rows, so the control account and
  the parties can never drift apart,
- the Trial Balance shows the control accounts **once**, never once per
  party.

## 2. The chart of accounts

| Code | Name | Type | Note |
| ---- | ---- | ---- | ---- |
| 1000 | Cash in Hand | ASSET | `isCash` |
| 1010 | Bank | ASSET | `isBank` |
| 1020 | Easypaisa | ASSET | `isBank` |
| 1030 | JazzCash | ASSET | `isBank` |
| 1100 | Customer Receivables | ASSET | control account, party lines |
| 1110 | Customer Advances | LIABILITY | customer ne pehle paisa diya |
| 1200 | Supplier Advances | ASSET | hum ne supplier ko pehle paisa diya |
| 1300 | Inventory | INVENTORY | stock ki value |
| 1500 | Supplier Payables | LIABILITY | control account, party lines |
| 1600 | Unapplied Payments | LIABILITY | payments jo kisi account par nahi lagi |
| 2100 | Tax Payable | LIABILITY | tax alag account mein (owner ka faisla) |
| 3000 | Opening Balance Equity | EQUITY | sirf shuruaat ke opening ke liye |
| 3100 | Owner Capital | EQUITY | |
| 3200 | Owner Drawings | EQUITY | owner ka apna paisa (expense nahi) |
| 4000 | Sales Revenue | REVENUE | |
| 4100 | Sales Returns | REVENUE | contra |
| 5000 | Cost of Goods Sold | EXPENSE | |
| 5100 | Purchase Returns | EXPENSE | contra |
| 6000 | Expenses | EXPENSE | har category ka apna account |
| 6100 | Salaries | EXPENSE | |
| 6200 | Rent | EXPENSE | |
| 6300 | Inventory Loss | EXPENSE | damaged / expired maal |
| 6400 | Cash Over / Short | EXPENSE | day close ka farq |
| 6500 | Bank Charges | EXPENSE | |

**Note on the control accounts.** There is only **one** account for the
customers and **one** for the suppliers. The account and the parties are the
same rows, so they cannot disagree:

| Account | What it holds | How its balance is known |
| ------- | ------------- | ------------------------ |
| 1100 Customer Receivables | every customer owes us | sum of the lines with `partyId` and this account |
| 1500 Supplier Payables | we owe every supplier | sum of the lines with `partyId` and this account |

There is **no separate control posting**. The control account is the account
of the party lines, so the total of the parties and the balance of the
account are the same number by construction, not by agreement.

The accounts 1000-1030 are cash and bank accounts. The owner can add more
(e.g. "Bank Account 2") and can disable one that is not used any more. A
disabled account stays in the book for the old entries and cannot be chosen
for a new entry.

## 3. The payment method and the account

Every payment method is mapped to a cash or bank account. The mapping is a
setting of the shop, so the owner can change it:

| Method | Account (default) |
| ------ | ----------------- |
| CASH | 1000 Cash in Hand |
| BANK_TRANSFER | 1010 Bank |
| CHEQUE | 1010 Bank |
| EASYPAISA | 1020 Easypaisa |
| JAZZCASH | 1030 JazzCash |
| CARD | 1010 Bank |

A payment whose method is not in the table, or whose method is empty, cannot
be posted. It goes to `1600 Unapplied Payments` and the shop is shown the
list of these payments until the method is corrected. That way nothing is
lost and nothing is guessed.

## 4. Advances are their own accounts

| What happened | Debit | Credit |
| ------------- | ----- | ------ |
| Customer ne pehle paisa diya (advance) | 1000 Cash | 1110 Customer Advances |
| Advance invoice par laga | 1110 Customer Advances | 1100 Customer Receivables |
| Customer ne bill 12,000 diya, 10,000 bacha | 1000 Cash | 1110 Customer Advances |
| Hum ne supplier ko pehle paisa diya | 1200 Supplier Advances | 1000 Cash |
| Advance par bill bana | 1500 Supplier Payables | 1200 Supplier Advances |
| Supplier ko zyada paisa diya | 1200 Supplier Advances | 1000 Cash |

The balance that the shop shows for a customer is
`receivable - customer advance`, and for a supplier it is
`payable - supplier advance`. So a customer who has an advance of 8,000 and
an unpaid bill of 10,000 is shown as 2,000 to be paid - which is what the
customer wants to see.

**The order in which the money is applied.** When a payment comes in, it is
applied to the **oldest unpaid invoice first**, then to the next one, and
whatever is left stays as an advance. The same order for the money we pay to
a supplier. This is what makes the acceptance test of the shop come out
right (see section 9).

## 5. The posting of every event

| Event | Debit | Credit |
| ----- | ----- | ------ |
| Sale (credit) | 1100 Customer Receivables (total) | 4000 Sales Revenue (net), 2100 Tax Payable (tax), 1300 Inventory (cost) |
| Sale - cash received at the counter | 1000 Cash (paid) | 1100 Customer Receivables (paid) |
| Purchase (credit) | 1300 Inventory (cost) | 1500 Supplier Payables (total) |
| Purchase - cash paid | 1500 Supplier Payables (paid) | 1000 Cash |
| Payment received, advance | 1000 Cash | 1110 Customer Advances |
| Payment received, applied to a bill | 1100 Customer Receivables | 1000 Cash |
| Payment made, advance | 1200 Supplier Advances | 1000 Cash |
| Payment made, applied to a bill | 1500 Supplier Payables | 1000 Cash |
| Sale return (goods back) | 1300 Inventory (cost), 4100 Sales Returns | 1100 Customer Receivables (the credit of the bill) |
| Sale return - paisa wapas | 1000 Cash | 1100 Customer Receivables |
| Purchase return (goods back to supplier) | 1500 Supplier Payables (credit) | 1300 Inventory (cost), 5100 Purchase Returns |
| Purchase return - paisa wapas mila | 1500 Supplier Payables | 1000 Cash |
| Stock write-off (damaged / expired) | 6300 Inventory Loss | 1300 Inventory |
| Stock recount (SET) | 6300 Inventory Loss (jiska nuqsan hua) ya 1300 Inventory (jo barh gaya) | 1300 Inventory |
| Expense | 6000 Expense category | 1000 Cash / 1010 Bank |
| Salary | 6100 Salaries | 1000 Cash / 1010 Bank |
| Rent | 6200 Rent | 1000 Cash / 1010 Bank |
| Deposit (cash -> bank) | 1010 Bank | 1000 Cash |
| Withdrawal (bank -> cash) | 1000 Cash | 1010 Bank |
| Day close - counted zyada | 6400 Cash Over/Short | 1000 Cash |
| Day close - counted kam | 1000 Cash | 6400 Cash Over/Short |
| Cancellation of a sale | the same entry, ulta | the same entry, ulta |
| Reversal of a payment | the same entry, ulta | the same entry, ulta |

**The reversal.** Nothing is ever deleted. A cancelled invoice or a reversed
payment gets a **new entry** with the debits and the credits of the old entry
swapped, and the old entry points to the new one (`reversedByEntryId`). The
old entry stays in the book, so the trail of the money is never broken. The
reports leave the cancelled documents out, the same way they do today.

## 6. Opening balances

All opening balances are posted **once**, against `3000 Opening Balance
Equity`:

| Opening | Debit | Credit |
| ------- | ----- | ------ |
| Cash in hand | 1000 Cash | 3000 Opening Balance Equity |
| Bank / Easypaisa / JazzCash | 1010/1020/1030 | 3000 Opening Balance Equity |
| Customers owe us | 1100 Customer Receivables (party by party) | 3000 Opening Balance Equity |
| We owe suppliers | 3000 Opening Balance Equity | 1500 Supplier Payables (party by party) |
| Stock of the shop | 1300 Inventory | 3000 Opening Balance Equity |

The stock of the shop is `stockQuantity x avgCost` of every product at the
moment the accounting starts. The opening entry is written **once** and is
marked as such, so running the backfill again never writes it twice.

The cash and the bank of the day the accounting starts are read from the
environment, so the owner sets them once:

| Variable | Account |
| -------- | ------- |
| `OPENING_CASH` | 1000 Cash in Hand |
| `OPENING_BANK` | 1010 Bank |
| `OPENING_EASYPAISA` | 1020 Easypaisa |
| `OPENING_JAZZCASH` | 1030 JazzCash |

While these numbers are not given, only the stock, the receivables, the
payables and the old records are posted. Nothing is guessed.

## 7. The backfill of the records that already exist

The records that are already in the book (the one invoice, the one purchase,
the products, the customer and the supplier) get their journal entries from a
script that can be run as often as you like:

1. every entry gets a `sourceType` and a `sourceId`, and that pair is
   **unique** - a second run finds the entry and does nothing,
2. the script runs in one transaction: either every entry is written, or
   nothing is written,
3. after every entry the code checks that the debits and the credits are
   equal; a difference stops the whole run,
4. the opening balances are written only once, in their own entry.

**The proof that nothing was lost.** Before and after the backfill the
following are shown side by side:

| What | Where it comes from |
| ---- | ------------------ |
| Balance of every customer | `Customer.balance` (as it is now) and the sum of the party lines of 1100 |
| Balance of every supplier | `Supplier.balance` (as it is now) and the sum of the party lines of 1500 |
| Stock of every product | `Product.stockQuantity` and `Product.avgCost` (as they are now) and the value of the inventory lines |
| The books balance | the sum of the debits and the sum of the credits of every entry |

If any line of that proof is different, the backfill is rolled back and
nothing changes.

## 8. The payments of the old book that cannot be mapped

The payments of the shop that are already there, and the ones of the book
before that, are mapped with the table of section 3. The ones that cannot be
mapped are listed and put in `1600 Unapplied Payments` until the owner says
which account they belong to.

In the database of the shop right now there is **no payment row at all**: the
invoice `MWS-2026-0001` carries `paidAmount = 1000` and the purchase
`POMWS-2026-0001` carries `paidAmount = 2000`, but there is no `Payment`
record for them. These two amounts are the ones that cannot be mapped to a
cash or bank account, because there is no method and no payment record. The
**decision of the owner**: they are posted to `1600 Unapplied Payments` with
a note "the old invoice, paid amount without a payment record", the balances
of the customer and the supplier stay exactly as they are, and the owner is
shown the two lines in the list of the payments to be mapped. The owner then
says "this was cash" or "this was the bank", and the line moves.

## 9. The three examples of the shop as journal entries

### 9.1 The customer

**First day.** Buys for 10,000, pays 6,000.

```
Dr 1100 Customer Receivables   10,000
   Cr 4000 Sales Revenue                  10,000
Dr 1000 Cash in Hand           6,000
   Cr 1100 Customer Receivables            6,000
```
The customer owes 4,000.

**Second day.** Buys for 10,000, pays 12,000. The money is applied to the
**oldest** bill first: 4,000 to the first bill, 8,000 to the new bill.

```
Dr 1100 Customer Receivables   10,000
   Cr 4000 Sales Revenue                  10,000
Dr 1100 Customer Receivables    4,000
   Cr 1000 Cash in Hand                   4,000
Dr 1100 Customer Receivables    8,000
   Cr 1000 Cash in Hand                   8,000
```
**Balance = 2,000** (the bill of the second day is 10,000, of which 8,000
was paid). No advance is left. ✔

### 9.2 The supplier

**First time.** Buys for 110,000, pays 100,000.

```
Dr 1300 Inventory            110,000
   Cr 1500 Supplier Payables           110,000
Dr 1500 Supplier Payables    100,000
   Cr 1000 Cash in Hand                100,000
```
We owe 10,000.

**Second time.** Buys for 110,000, pays 130,000. The bill of the shop is now
120,000, so 120,000 of the payment settles it and 10,000 is left.

```
Dr 1300 Inventory            110,000
   Cr 1500 Supplier Payables           110,000
Dr 1500 Supplier Payables    120,000
   Cr 1000 Cash in Hand                120,000
Dr 1200 Supplier Advances     10,000
   Cr 1000 Cash in Hand                 10,000
```
We owe nothing, and **10,000 is our advance** with the supplier. The next
purchase takes it automatically:

```
Dr 1300 Inventory             (the amount of the bill)
   Cr 1500 Supplier Payables            (the amount of the bill)
Dr 1500 Supplier Payables     10,000
   Cr 1200 Supplier Advances             10,000
```
✔

### 9.3 The profit

```
   Cr 4000 Sales Revenue          50,000   (the sales of the period)
Dr 5000 Cost of Goods Sold        50,000   (the cost of what was sold)
                                     -> gross profit 50,000
Dr 6000 Expenses                   7,000   (the expenses of the period)
   Cr 1000 Cash in Hand                   7,000
```
**Net profit = 50,000 - 7,000 = 43,000.** ✔

## 10. The answers of the owner

The owner has approved the design and these answers:

1. **Tax** - a **separate account `2100 Tax Payable`**, so the sales revenue
   stays clean. (done)
2. **The two old paid amounts** (1,000 and 2,000 of section 8) - they are
   posted to **`1600 Unapplied Payments`**, with a note, until the owner says
   which cash or bank account they belong to. (done)
3. **The customer advances** - they are shown in the khata of the customer as
   a **separate line**. (done)
4. **Owner drawings** - money taken out by the owner is **`3200 Owner
   Drawings`**, not an expense, so the profit is not changed by it. (done)
5. **Easypaisa and JazzCash** - they are **separate accounts** (1020 and
   1030). (done)
6. **The opening balances of the shop** - the owner has still not told the
   cash and the bank of the day the accounting starts. They are read from
   `OPENING_CASH`, `OPENING_BANK`, `OPENING_EASYPAISA` and
   `OPENING_JAZZCASH`. Until they are given, only the stock, the
   receivables, the payables and the old records are posted.

## 11. The steps that follow

| Step | What | Where it stands |
| ---- | ---- | --------------- |
| 1 | This design | **approved** |
| 2 | The tables `Account`, `JournalEntry`, `JournalLine`, the chart of accounts, the opening balances, the backfill script and the proof | **done** |
| 3 | The posting of the sale, the purchase, the payment, the return and the adjustment, and the advance that applies itself | next, after the approval of step 2 |
| 4 | The expenses and the salaries | |
| 5 | The cash, the bank and the closing of the day | |
| 6 | The profit and the reports (Profit & Loss, Trial Balance, Balance Sheet, Cash Flow) | |
| 7 | The users, the permissions, the audit log and the mobile view | |
| 8 | The expiry and the damaged stock | |
| 9 | The backup to the external drive and to Google Drive | |

### How step 2 is run

```
bun run --cwd apps/server db:accounting -- backfill   # likhta hai (dobara chalane se kuch nahi hota)
bun run --cwd apps/server db:accounting -- proof      # sirf saboot
bun run --cwd apps/server db:accounting -- trial      # trial balance
bun run --cwd apps/server db:accounting -- accounts   # chart of accounts
```
