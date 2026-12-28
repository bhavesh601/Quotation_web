import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import * as XLSX from 'xlsx';
import { PRODUCT_UNITS } from './src/lib/money.ts';
import {
  generateQuotationPdfBuffer,
  safeStr,
  type PdfPayload,
} from './src/lib/pdfGenerator.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}



async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      smtpConfigured: isSmtpConfigured(),
      smtpHost: process.env.SMTP_HOST ? process.env.SMTP_HOST : null,
      smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || null,
    });
  });

  app.post('/api/quotations/pdf', async (req: Request, res: Response) => {
    try {
      const payload = req.body as PdfPayload;
      if (!payload || !payload.quotation || !Array.isArray(payload.quotation.items)) {
        res.status(400).json({ error: 'Invalid quotation payload for PDF generation.' });
        return;
      }
      const pdfBuffer = await generateQuotationPdfBuffer(payload);
      const qNum = safeStr(payload.quotation.quoteNumber, 'Quotation').replace(/[^a-zA-Z0-9_-]/g, '_');
      const rev = Number(payload.quotation.revisionNumber) || 1;
      const filename = rev > 1 ? `${qNum}-Rev${rev}.pdf` : `${qNum}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      console.error('PDF generation failed:', err);
      res.status(500).json({ error: 'Failed to generate quotation PDF document.' });
    }
  });

  app.post('/api/quotations/send-email', async (req: Request, res: Response) => {
    try {
      const { to, subject, message, payload } = req.body as {
        to?: string;
        subject?: string;
        message?: string;
        payload?: PdfPayload;
      };

      const recipient = safeStr(to);
      if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
        res.status(400).json({ error: 'Please provide a valid recipient email address.' });
        return;
      }
      if (!payload?.quotation) {
        res.status(400).json({ error: 'Quotation payload is required.' });
        return;
      }

      if (!isSmtpConfigured()) {
        res.status(503).json({
          sent: false,
          configured: false,
          message:
            'SMTP email service is not configured on the server. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in environment variables to send emails with PDF attachments.',
        });
        return;
      }

      const pdfBuffer = await generateQuotationPdfBuffer(payload);
      const qNum = safeStr(payload.quotation.quoteNumber, 'Quotation').replace(/[^a-zA-Z0-9_-]/g, '_');
      const rev = Number(payload.quotation.revisionNumber) || 1;
      const filename = rev > 1 ? `${qNum}-Rev${rev}.pdf` : `${qNum}.pdf`;

      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST!.trim(),
        port: Number(process.env.SMTP_PORT) || 587,
        secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
      });

      const fromAddress = (process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
      const emailSubject = safeStr(subject, `Quotation ${qNum}`);
      const emailText = safeStr(message, `Please find attached quotation ${qNum}.`);

      const info = await transporter.sendMail({
        from: fromAddress,
        to: recipient,
        subject: emailSubject,
        text: emailText,
        attachments: [
          {
            filename,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      });

      res.json({
        sent: true,
        configured: true,
        messageId: info.messageId,
      });
    } catch (err) {
      console.error('SMTP email dispatch error:', err);
      res.status(500).json({
        sent: false,
        configured: isSmtpConfigured(),
        error: err instanceof Error ? err.message : 'Email delivery failed.',
      });
    }
  });

  app.post('/api/catalog/parse-upload', (req: Request, res: Response) => {
    try {
      const { fileName, base64Data } = req.body as {
        fileName?: string;
        base64Data?: string;
      };
      if (!base64Data || typeof base64Data !== 'string') {
        res.status(400).json({ error: 'No spreadsheet file provided.' });
        return;
      }
      const ext = path.extname(safeStr(fileName, '')).toLowerCase();
      if (!['.csv', '.xlsx', '.xls'].includes(ext)) {
        res.status(400).json({ error: 'Unsupported file format. Upload a .csv, .xlsx, or .xls file.' });
        return;
      }

      const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.length > 4 * 1024 * 1024) {
        res.status(400).json({ error: 'File exceeds the 4 MB upload limit.' });
        return;
      }

      const workbook = XLSX.read(buf, { type: 'buffer' });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        res.status(400).json({ error: 'No worksheets found in the uploaded file.' });
        return;
      }
      const sheet = workbook.Sheets[firstSheet];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      if (rawRows.length === 0) {
        res.status(400).json({ error: 'The uploaded file contains no data rows.' });
        return;
      }
      if (rawRows.length > 500) {
        res.status(400).json({ error: 'Please upload at most 500 products per batch.' });
        return;
      }

      const normalizeKey = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
      const validUnits = new Set<string>(PRODUCT_UNITS);

      const findVal = (row: Record<string, unknown>, candidates: string[]): string => {
        const entries = Object.entries(row);
        for (const cand of candidates) {
          const hit = entries.find(([k]) => normalizeKey(k) === cand);
          if (hit !== undefined && String(hit[1]).trim() !== '') {
            return String(hit[1]).trim();
          }
        }
        return '';
      };

      const parsed = rawRows.map((row, idx) => {
        const errors: string[] = [];
        const name = findVal(row, ['name', 'productname', 'product', 'item', 'itemname', 'title']);
        const sku = findVal(row, ['sku', 'code', 'productcode', 'itemcode']);
        const hsnCode = findVal(row, ['hsn', 'hsncode', 'sac', 'hsnsac']);
        const description = findVal(row, ['description', 'desc', 'details']);
        const category = findVal(row, ['category', 'group', 'type']) || 'General';
        const rawUnit = findVal(row, ['unit', 'uom', 'unitofmeasurement']) || 'Pieces';
        const rawPrice = findVal(row, ['unitprice', 'price', 'sellingprice', 'rate', 'mrp']);
        const rawGst = findVal(row, ['gstrate', 'gst', 'gstpercentage', 'tax', 'taxrate']);
        const rawStatus = findVal(row, ['status', 'availability']).toLowerCase();

        if (!name) errors.push('Missing product name');
        if (!sku) errors.push('Missing SKU / code');

        const unitPrice = Number(rawPrice.replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
          errors.push('Invalid unit price');
        }

        const gstRate = rawGst === '' ? 18 : Number(rawGst.replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
          errors.push('GST % must be 0–100');
        }

        const matchedUnit =
          Array.from(validUnits).find((u) => u.toLowerCase() === rawUnit.toLowerCase()) || 'Pieces';
        const status: 'active' | 'archived' =
          rawStatus === 'archived' || rawStatus === 'inactive' ? 'archived' : 'active';

        return {
          rowNumber: idx + 2,
          name,
          sku,
          hsnCode,
          description,
          category,
          unit: matchedUnit,
          unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? Math.round(unitPrice * 100) / 100 : 0,
          gstRate: Number.isFinite(gstRate) && gstRate >= 0 && gstRate <= 100 ? gstRate : 18,
          status,
          errors,
        };
      });

      res.json({ rows: parsed });
    } catch (err) {
      console.error('Catalog upload parse error:', err);
      res.status(500).json({ error: 'Unable to parse spreadsheet file. Verify it is a valid CSV or Excel document.' });
    }
  });

  // Serve frontend via Vite middleware in dev, static dist in prod
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuoteLedger server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
