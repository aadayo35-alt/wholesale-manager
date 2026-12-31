/**
 * Reports page.
 *
 * Builds the report on the server and shows it on screen, with a download
 * button for the Excel workbook and the PDF document.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { apiDownload, apiGetData, saveBlob } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, SelectInput, TextInput } from '@/components/ui/Form';
import { ErrorState, EmptyState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/format';
import type { Customer, ReportDefinition, ReportType, Supplier } from '@wholesale/types';
import { messageOfError } from '@/lib/errorMessage';

const REPORT_OPTIONS: { value: ReportType; label: string; description: string }[] = [
  {
    value: 'SALES',
    label: 'Sales report',
    description: 'Every invoice with its totals, payments and outstanding balance.',
  },
  {
    value: 'PURCHASES',
    label: 'Purchase report',
    description: 'Every purchase bill with the amount still owed to suppliers.',
  },
  {
    value: 'INVENTORY',
    label: 'Inventory report',
    description: 'Stock on hand, reorder levels and the value of the stock.',
  },
  {
    value: 'CUSTOMER_LEDGER',
    label: 'Customer ledger',
    description: 'Statement of account for one customer.',
  },
  {
    value: 'SUPPLIER_LEDGER',
    label: 'Supplier ledger',
    description: 'Statement of account for one supplier.',
  },
];

export function ReportsPage() {
  const { shop } = useAuth();
  const [type, setType] = useState<ReportType>('SALES');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [partyId, setPartyId] = useState('');
  const [downloading, setDownloading] = useState<'xlsx' | 'pdf' | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const needsParty = type === 'CUSTOMER_LEDGER' || type === 'SUPPLIER_LEDGER';

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
    enabled: type === 'CUSTOMER_LEDGER',
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGetData<Supplier[]>('/suppliers'),
    enabled: type === 'SUPPLIER_LEDGER',
  });

  const reportQuery = useQuery({
    queryKey: ['report', type, from, to, partyId],
    queryFn: () =>
      apiGetData<ReportDefinition>('/reports', {
        type,
        from: from || undefined,
        to: to || undefined,
        partyId: needsParty ? partyId || undefined : undefined,
      }),
    enabled: !needsParty || Boolean(partyId),
  });

  const download = async (format: 'xlsx' | 'pdf'): Promise<void> => {
    setDownloading(format);
    setDownloadError(null);
    try {
      const blob = await apiDownload('/reports', {
        type,
        format,
        from: from || undefined,
        to: to || undefined,
        partyId: needsParty ? partyId || undefined : undefined,
      });
      const name = (reportQuery.data?.title ?? 'report')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      saveBlob(blob, `${name || 'report'}.${format}`);
    } catch {
      setDownloadError('The export could not be generated. Please try again.');
    } finally {
      setDownloading(null);
    }
  };

  const report = reportQuery.data;
  const selectedOption = REPORT_OPTIONS.find((option) => option.value === type);

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card>
        <CardHeader
          title="Reports"
          description="Build a report from the live records and download it as Excel or PDF."
          actions={
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<FileSpreadsheet className="h-4 w-4" />}
                onClick={() => void download('xlsx')}
                loading={downloading === 'xlsx'}
                disabled={!report || Boolean(downloading)}
              >
                Excel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<FileDown className="h-4 w-4" />}
                onClick={() => void download('pdf')}
                loading={downloading === 'pdf'}
                disabled={!report || Boolean(downloading)}
              >
                PDF
              </Button>
            </div>
          }
        />
        <CardBody>
          {downloadError ? (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {downloadError}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Field label="Report" htmlFor="report-type">
              <SelectInput
                id="report-type"
                value={type}
                onChange={(event) => {
                  setType(event.target.value as ReportType);
                  setPartyId('');
                }}
              >
                {REPORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectInput>
            </Field>

            {needsParty ? (
              <Field
                label={type === 'CUSTOMER_LEDGER' ? 'Customer' : 'Supplier'}
                htmlFor="report-party"
                required
              >
                <SelectInput
                  id="report-party"
                  value={partyId}
                  onChange={(event) => setPartyId(event.target.value)}
                >
                  <option value="">
                    Select a {type === 'CUSTOMER_LEDGER' ? 'customer' : 'supplier'}
                  </option>
                  {(type === 'CUSTOMER_LEDGER'
                    ? customersQuery.data
                    : suppliersQuery.data
                  )?.map((party) => (
                    <option key={party.id} value={party.id}>
                      {party.name} - {party.code}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            ) : null}

            <Field label="From" htmlFor="report-from">
              <TextInput
                id="report-from"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>

            <Field label="To" htmlFor="report-to">
              <TextInput
                id="report-to"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            </Field>
          </div>

          {selectedOption ? (
            <p className="mt-3 text-xs text-slate-500">{selectedOption.description}</p>
          ) : null}
        </CardBody>
      </Card>

      {!needsParty || partyId ? (
        reportQuery.isLoading ? (
          <Card>
            <CardBody className="space-y-2">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </CardBody>
          </Card>
        ) : reportQuery.isError ? (
          <Card>
            <ErrorState message={messageOfError(reportQuery.error)} onRetry={() => void reportQuery.refetch()} />
          </Card>
        ) : !report || report.rows.length === 0 ? (
          <Card>
            <EmptyState
              title="No records in this period"
              description="Change the date range or pick another report."
            />
          </Card>
        ) : (
          <Card>
            <CardHeader
              title={report.title}
              description={`${report.rows.length} record${report.rows.length === 1 ? '' : 's'} · generated ${new Date(report.generatedAt).toLocaleString()}`}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs uppercase tracking-wide text-slate-500">
                    {report.columns.map((column) => (
                      <th key={column} className="px-4 py-2.5 font-medium whitespace-nowrap">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {report.rows.map((row, index) => (
                    <tr key={index} className="hover:bg-slate-50/70">
                      {report.columns.map((column) => {
                        const value = row[column];
                        const numeric = typeof value === 'number';
                        return (
                          <td
                            key={column}
                            className={`px-4 py-2.5 whitespace-nowrap ${
                              numeric ? 'text-right text-navy-900' : 'text-slate-700'
                            }`}
                          >
                            {numeric
                              ? formatCurrency(value as number, shop?.currency)
                              : (value ?? '-')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/60 font-semibold">
                    {report.columns.map((column, index) => {
                      const total = report.totals[column.toLowerCase()];
                      return (
                        <td
                          key={column}
                          className={`px-4 py-2.5 ${index === 0 ? '' : 'text-right'}`}
                        >
                          {index === 0
                            ? 'TOTAL'
                            : total !== undefined
                              ? formatCurrency(total, shop?.currency)
                              : ''}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        )
      ) : null}
    </div>
  );
}
