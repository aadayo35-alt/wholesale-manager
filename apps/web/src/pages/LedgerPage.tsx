/**
 * Ledger page - the statement of account for a customer or a supplier.
 *
 * Shows every invoice, return and payment in one running balance, so the
 * owner can see exactly what a party owes and what has been settled.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field, SelectInput, TextInput } from '@/components/ui/Form';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { LEDGER_ENTRY_TYPES } from '@wholesale/constants';
import { formatCurrency, formatDate } from '@/lib/format';
import type { Customer, LedgerEntryType, PartyLedger, Supplier } from '@wholesale/types';
import { messageOfError } from '@/lib/errorMessage';

type PartyType = 'CUSTOMER' | 'SUPPLIER';

export function LedgerPage() {
  const { shop } = useAuth();
  const [partyType, setPartyType] = useState<PartyType>('CUSTOMER');
  const [partyId, setPartyId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [entryType, setEntryType] = useState<LedgerEntryType | ''>('');

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
    enabled: partyType === 'CUSTOMER',
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGetData<Supplier[]>('/suppliers'),
    enabled: partyType === 'SUPPLIER',
  });

  const parties = partyType === 'CUSTOMER' ? customersQuery.data : suppliersQuery.data;

  const ledgerQuery = useQuery({
    queryKey: ['ledger', partyType, partyId, from, to, entryType],
    queryFn: () =>
      apiGetData<PartyLedger>(
        partyType === 'CUSTOMER' ? '/ledger/customer' : '/ledger/supplier',
        {
          partyId,
          from: from || undefined,
          to: to || undefined,
          entryType: entryType || undefined,
        },
      ),
    enabled: Boolean(partyId),
  });

  const ledger = ledgerQuery.data;

  const summary = useMemo(() => {
    if (!ledger) return null;
    return {
      opening: ledger.openingBalance,
      debit: ledger.totalDebit,
      credit: ledger.totalCredit,
      closing: ledger.closingBalance,
    };
  }, [ledger]);

  const changeType = (next: PartyType): void => {
    setPartyType(next);
    setPartyId('');
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card>
        <CardHeader
          title="Ledger"
          description="Statement of account for a customer or a supplier."
          actions={
            ledger ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() => window.print()}
              >
                Print
              </Button>
            ) : null
          }
        />
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
            <Field label="Party type" htmlFor="ledger-type">
              <SelectInput
                id="ledger-type"
                value={partyType}
                onChange={(event) => changeType(event.target.value as PartyType)}
              >
                <option value="CUSTOMER">Customer</option>
                <option value="SUPPLIER">Supplier</option>
              </SelectInput>
            </Field>

            <Field label={partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} htmlFor="ledger-party">
              <SelectInput
                id="ledger-party"
                value={partyId}
                onChange={(event) => setPartyId(event.target.value)}
              >
                <option value="">Select a {partyType === 'CUSTOMER' ? 'customer' : 'supplier'}</option>
                {(parties ?? []).map((party) => (
                  <option key={party.id} value={party.id}>
                    {party.name} - {party.code}
                  </option>
                ))}
              </SelectInput>
            </Field>

            <Field label="From" htmlFor="ledger-from">
              <TextInput
                id="ledger-from"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>

            <Field label="To" htmlFor="ledger-to">
              <TextInput
                id="ledger-to"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            </Field>

            <Field label="Entry type" htmlFor="ledger-entry-type">
              <SelectInput
                id="ledger-entry-type"
                value={entryType}
                onChange={(event) => setEntryType(event.target.value as LedgerEntryType | '')}
              >
                <option value="">All entries</option>
                {LEDGER_ENTRY_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option.replace('_', ' ')}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
        </CardBody>
      </Card>

      {!partyId ? (
        <Card>
          <EmptyState
            title="Select a party"
            description="Choose a customer or supplier to see their statement of account."
          />
        </Card>
      ) : ledgerQuery.isLoading ? (
        <Card>
          <CardBody className="space-y-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </CardBody>
        </Card>
      ) : ledgerQuery.isError ? (
        <Card>
          <ErrorState message={messageOfError(ledgerQuery.error)} onRetry={() => void ledgerQuery.refetch()} />
        </Card>
      ) : !ledger || ledger.entries.length === 0 ? (
        <Card>
          <EmptyState
            title="No transactions"
            description="This party has no invoices, returns or payments in the selected period."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryTile
              label="Opening balance"
              value={formatCurrency(summary?.opening ?? 0, shop?.currency)}
            />
            <SummaryTile
              label="Total debits"
              value={formatCurrency(summary?.debit ?? 0, shop?.currency)}
              tone="text-red-600"
            />
            <SummaryTile
              label="Total credits"
              value={formatCurrency(summary?.credit ?? 0, shop?.currency)}
              tone="text-green-600"
            />
            <SummaryTile
              label="Closing balance"
              value={formatCurrency(summary?.closing ?? 0, shop?.currency)}
              tone="text-navy-900"
            />
          </div>

          <Card>
            <CardHeader
              title={ledger.partyName}
              description={`${ledger.partyCode}${ledger.phone ? ` · ${ledger.phone}` : ''}`}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 font-medium">Reference</th>
                    <th className="px-4 py-2.5 font-medium">Description</th>
                    <th className="px-4 py-2.5 text-right font-medium">Debit</th>
                    <th className="px-4 py-2.5 text-right font-medium">Credit</th>
                    <th className="px-4 py-2.5 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {ledger.entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                        {formatDate(entry.date)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-navy-900">{entry.reference}</span>
                          <Badge tone="neutral">{entry.type.replace('_', ' ')}</Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{entry.description}</td>
                      <td className="px-4 py-3 text-right text-red-600">
                        {entry.debit > 0 ? formatCurrency(entry.debit, shop?.currency) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right text-green-600">
                        {entry.credit > 0 ? formatCurrency(entry.credit, shop?.currency) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-navy-900">
                        {formatCurrency(entry.balance, shop?.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone = 'text-navy-900',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-card">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-base font-bold ${tone}`}>{value}</p>
    </div>
  );
}
