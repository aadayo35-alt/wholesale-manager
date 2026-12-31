/**
 * Reports page.
 *
 * PDF and Excel export arrives in a later phase; this screen explains what is
 * available and keeps the navigation model complete.
 */
import { BarChart3, FileSpreadsheet, FileText } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';

const PLANNED_REPORTS = [
  {
    title: 'Sales summary',
    description: 'Daily and monthly sales totals, by invoice, customer and product.',
    icon: FileText,
  },
  {
    title: 'Purchases summary',
    description: 'Supplier-wise purchase totals and outstanding payables.',
    icon: FileText,
  },
  {
    title: 'Stock valuation',
    description: 'Stock value by category, product and reorder status.',
    icon: BarChart3,
  },
  {
    title: 'Receivables ageing',
    description: 'Outstanding customer balances grouped by age.',
    icon: BarChart3,
  },
];

export function ReportsPage() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Card>
        <CardHeader
          title="Reports"
          description="Report generation and PDF/Excel export are planned for a later phase."
        />
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {PLANNED_REPORTS.map((report) => {
              const Icon = report.icon;
              return (
                <div key={report.title} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900">{report.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">{report.description}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex items-start gap-3 rounded-lg border border-orange-200 bg-orange-50 p-4">
            <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
            <p className="text-xs leading-relaxed text-orange-800">
              Excel and PDF export requires a native spreadsheet renderer. It is scheduled for the
              reporting phase so that the offline bundle stays small and fast on low-end shop
              hardware.
            </p>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
