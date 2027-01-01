# Muzamil Wholesale Shop: ERP & Accounting Requirements

(English translation of the client's Urdu document)

## Goal

One software holding all shop accounts: purchases, sales, remaining stock,
receivables, payables, daily expenses and real profit after all expenses.
Every entry updates all related accounts automatically. No separate registers
or calculator work.

## Modules

1. **Sales:** customer, items, quantity, rate, bill total, cash or credit.
   Each sale reduces stock and updates the customer ledger.
2. **Purchases:** supplier, items, quantity, bill amount, amount paid. Unpaid
   amount goes to the supplier ledger; stock increases.
3. **Inventory:** quantity on hand per item, purchase cost, sales, stock
   value, low-stock alerts, damaged and expired goods.
4. **Customer ledger:** all purchases, payments, credit and balance, updated
   automatically.
5. **Supplier ledger:** purchases, payments, balance and advances. An advance
   adjusts automatically against the next purchase.
6. **Expenses:** daily, weekly and monthly totals, with date, amount and
   description.
   - Employee salaries: employees, salary of each, paid and remaining.
   - Shop rent: monthly, paid and outstanding.
   - Tea, food, water and small daily costs.
   - Electricity, transport, loading, repairs, internet and others.
   - The user can create new categories. All expenses reduce profit.
7. **Accounting and general ledger:** linked accounts for cash, bank,
   customers, suppliers, purchases, sales, stock and expenses. Debit, credit,
   opening balances, general ledger.
8. **Returns and adjustments:** customer and supplier returns correct stock,
   party ledger and financial accounts.
9. **Reports:** daily sales, purchases, expenses, profit, receivables,
   payables, stock value; monthly and yearly Profit & Loss, Balance Sheet,
   Cash Flow, Trial Balance.
10. **Cash and bank:** cash in hand, bank balance, receipts, payments,
    deposits, withdrawals. At closing, compare expected cash with counted
    cash.
11. **Dashboard:** today's sales, purchases, expenses, profit, current cash,
    receivables, payables, stock.
12. **Users and security:** owner/admin has full control; staff accounts with
    permissions set by the owner; record who created or changed each entry; up
    to five users.
13. **Desktop and backup:** runs on a Windows PC or laptop, works offline,
    backs up to the computer and an external hard drive, plus Google Drive
    when internet is available.
14. **Mobile view-only:** view and search reports, sales, purchases, stock
    and ledgers. No create, edit, delete or save from mobile.
15. **Future:** full online mode, more branches, mobile/computer sync,
    barcode scanning, cloud.

## Developer rules

1. Every sale, purchase, receipt, payment and expense posts to its accounts
   automatically.
2. Old balances and new payments adjust automatically.
3. Stock, cash, bank and ledger stay linked.
4. Gross profit and net profit (after expenses) are shown separately.
5. No financial entry completes without its accounting record.
6. All records are safe, searchable and available by date.

## Acceptance tests

- **Customer:** buys 10,000, pays 6,000 (balance 4,000). Next day buys 10,000,
  pays 12,000. Balance = **2,000**.
- **Supplier:** buy 110,000, pay 100,000 (balance 10,000). Buy 110,000, pay
  130,000. 120,000 settles everything, **10,000** becomes our advance.
- **Profit:** gross profit 50,000 minus expenses 7,000 = net profit
  **43,000**.
