/**
 * Reports controller.
 *
 * The same report can be returned as JSON (for the on-screen preview) or
 * downloaded as an Excel workbook or a PDF document.
 */
import type { Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { issueDownloadToken } from '../lib/jwt.js';
import * as reportsService from '../services/reports.service.js';
import type { ReportType } from '@wholesale/types';

export async function getReport(req: Request, res: Response): Promise<void> {
  const { type, from, to, partyId, format } = req.query as unknown as {
    type: ReportType;
    from?: Date;
    to?: Date;
    partyId?: string;
    format: 'json' | 'xlsx' | 'pdf';
  };

  const report = await reportsService.buildReport({ type, from, to, partyId });

  if (format === 'xlsx') {
    const buffer = await reportsService.renderExcel(report);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(report.title)}.xlsx"`);
    res.send(buffer);
    return;
  }

  if (format === 'pdf') {
    const shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });
    const buffer = await reportsService.renderPdf(report, shop?.name ?? 'Wholesale Manager');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(report.title)}.pdf"`);
    res.send(buffer);
    return;
  }

  // The preview carries a short lived download token, so the browser can
  // start the file download with a plain link.
  res.json({
    data: {
      ...report,
      downloadToken: issueDownloadToken(req.auth?.userId ?? ''),
    },
  });
}

/** Builds a safe file name from the report title. */
function fileName(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'report'
  );
}
