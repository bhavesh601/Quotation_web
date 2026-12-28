import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import {
  amountInWords,
  formatCurrencyAscii,
  formatCurrencyPdf,
  type CurrencyCode,
} from './money.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface PdfLineItem {
  name?: string;
  sku?: string;
  hsnCode?: string;
  description?: string;
  unit?: string;
  qty?: number;
  unitPrice?: number;
  discountType?: string;
  discountValue?: number;
  lineDiscount?: number;
  gstRate?: number;
  lineTaxable?: number;
  lineTotal?: number;
}

export interface PdfSlab {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface PdfPayload {
  company: {
    companyName?: string;
    logoDataUrl?: string;
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    email?: string;
    phone?: string;
    website?: string;
    gstin?: string;
    bankName?: string;
    accountName?: string;
    accountNumber?: string;
    ifscCode?: string;
    branch?: string;
    currency?: CurrencyCode;
    accentColor?: string;
  };
  quotation: {
    quoteNumber?: string;
    revisionNumber?: number;
    quoteDate?: string;
    validUntil?: string;
    referenceNumber?: string;
    salespersonName?: string;
    taxType?: 'intra' | 'inter';
    gstMode?: 'exclusive' | 'inclusive';
    customerSnapshot?: {
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
      billingAddress?: string;
      shippingAddress?: string;
      gstin?: string;
      state?: string;
      city?: string;
      postalCode?: string;
    };
    items?: PdfLineItem[];
    totals?: {
      subtotal?: number;
      itemDiscounts?: number;
      globalDiscount?: number;
      totalDiscount?: number;
      taxableAmount?: number;
      cgst?: number;
      sgst?: number;
      igst?: number;
      totalTax?: number;
      roundOff?: number;
      grandTotal?: number;
      taxSlabs?: PdfSlab[];
    };
    paymentTerms?: string;
    deliveryTerms?: string;
    warrantyInfo?: string;
    notes?: string;
    termsAndConditions?: string;
    additionalInstructions?: string;
  };
}

export function safeStr(val: unknown, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
}

const DEFAULT_COMPANY_NAME = 'Veera it';
const NAVY = '#0F2744';
const NAVY_MID = '#1E3A5F';
const INK = '#0F172A';
const BODY = '#334155';
const MUTED = '#64748B';
const RULE = '#CBD5E1';
const ROW_LINE = '#E2E8F0';
const TINT = '#F4F6F9';
const ALT_ROW = '#F8FAFC';

function resolveFontPaths(): {
  regular: string | null;
  bold: string | null;
  italic: string | null;
  displayBold: string | null;
} {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts'),
    path.resolve(process.cwd(), 'assets/fonts'),
    '/usr/share/fonts/truetype/noto',
  ];
  const find = (fileName: string): string | null => {
    for (const dir of candidates) {
      const full = path.join(dir, fileName);
      if (fs.existsSync(full)) return full;
    }
    return null;
  };
  return {
    regular: find('NotoSans-Regular.ttf'),
    bold: find('NotoSans-Bold.ttf'),
    italic: find('NotoSans-Italic.ttf'),
    displayBold: find('NotoSansDisplay-Bold.ttf'),
  };
}

function resolveBrandColor(val: unknown): string {
  // Always maintain sophisticated deep navy as primary unless user explicitly chose a non-default dark corporate hex
  if (
    typeof val === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(val.trim()) &&
    val.trim().toUpperCase() !== '#1E40AF'
  ) {
    return val.trim();
  }
  return NAVY;
}

function formatDateDisplay(iso: string): string {
  const clean = safeStr(iso);
  if (!clean) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const mIdx = Number(match[2]) - 1;
  return `${match[3]} ${months[mIdx] || match[2]} ${match[1]}`;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'VI';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function generateQuotationPdfBuffer(payload: PdfPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const company = payload.company || {};
      const quote = payload.quotation || {};
      const customer = quote.customerSnapshot || {};
      const totals = quote.totals || {};
      const items = Array.isArray(quote.items) ? quote.items : [];

      const companyName = safeStr(company.companyName, DEFAULT_COMPANY_NAME) || DEFAULT_COMPANY_NAME;
      const qNum = safeStr(quote.quoteNumber, 'DRAFT');
      const revNum = Number(quote.revisionNumber) || 1;
      const qDisplay = revNum > 1 ? `${qNum}  (Rev ${revNum})` : qNum;
      const currency: CurrencyCode = (['INR', 'USD', 'EUR', 'GBP'] as const).includes(
        company.currency as CurrencyCode
      )
        ? (company.currency as CurrencyCode)
        : 'INR';

      const primary = resolveBrandColor(company.accentColor);

      // Zero PDFKit auto-margins so footers/elements NEVER silently trigger extra blank pages.
      // All vertical flow & pagination are controlled explicitly by PAGE_BOTTOM_LIMIT.
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        bufferPages: true,
        autoFirstPage: true,
        info: {
          Title: `Quotation ${qNum}${revNum > 1 ? ` Rev ${revNum}` : ''} - ${companyName}`,
          Author: companyName,
          Subject: `Commercial Quotation ${qNum}`,
          Creator: `${companyName} Quotation System`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Embed Noto Sans TrueType fonts (native Unicode ₹ Rupee glyph support + crisp corporate rendering)
      const fp = resolveFontPaths();
      const hasUnicodeFont = Boolean(fp.regular && fp.bold);
      const F_REG = hasUnicodeFont ? 'CorpRegular' : 'Helvetica';
      const F_BOLD = hasUnicodeFont ? 'CorpBold' : 'Helvetica-Bold';
      const F_ITALIC = fp.italic ? 'CorpItalic' : 'Helvetica-Oblique';
      const F_DISPLAY = fp.displayBold ? 'CorpDisplay' : F_BOLD;

      if (fp.regular && fp.bold) {
        doc.registerFont('CorpRegular', fp.regular);
        doc.registerFont('CorpBold', fp.bold);
        if (fp.italic) doc.registerFont('CorpItalic', fp.italic);
        if (fp.displayBold) doc.registerFont('CorpDisplay', fp.displayBold);
      }

      const money = (amount: number): string =>
        hasUnicodeFont ? formatCurrencyPdf(amount, currency) : formatCurrencyAscii(amount, currency);

      const pageW = doc.page.width; // 595.28
      const pageH = doc.page.height; // 841.89
      const left = 34;
      const right = pageW - 34;
      const contentW = right - left; // 527.28
      const FOOTER_LINE_Y = pageH - 36;
      const PAGE_BOTTOM_LIMIT = pageH - 48; // strict content cutoff leaving clean breathing room above footer

      // Helper: fit single-line numeric text cleanly inside column width
      const drawFittedRight = (
        text: string,
        x: number,
        yPos: number,
        width: number,
        fontName: string,
        preferredSize: number,
        color: string
      ) => {
        doc.font(fontName).fillColor(color);
        let size = preferredSize;
        doc.fontSize(size);
        while (size > 5.4 && doc.widthOfString(text) > width) {
          size -= 0.3;
          doc.fontSize(size);
        }
        doc.text(text, x, yPos + (preferredSize - size) * 0.45, {
          width,
          align: 'right',
          lineBreak: false,
        });
      };

      const startContinuationPage = (label: string) => {
        doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
        doc.rect(0, 0, pageW, 3.5).fill(primary);
        doc
          .font(F_BOLD)
          .fontSize(8)
          .fillColor(primary)
          .text(companyName, left, 18, { width: 240, lineBreak: false });
        doc
          .font(F_REG)
          .fontSize(7.5)
          .fillColor(MUTED)
          .text(`QUOTATION ${qDisplay}  ·  ${label}`, right - 260, 18.5, {
            width: 260,
            align: 'right',
            lineBreak: false,
          });
        doc
          .moveTo(left, 31)
          .lineTo(right, 31)
          .strokeColor(RULE)
          .lineWidth(0.5)
          .stroke();
        return 42;
      };

      // ============================================================
      // 1. PREMIUM CORPORATE HEADER
      // ============================================================
      doc.rect(0, 0, pageW, 5).fill(primary);

      let logoEndX = left;
      const logoData = safeStr(company.logoDataUrl);
      let logoDrawn = false;
      if (logoData && /^data:image\/(png|jpe?g);base64,/.test(logoData)) {
        try {
          const base64 = logoData.split(',')[1];
          const imgBuf = Buffer.from(base64, 'base64');
          if (imgBuf.length < 250000) {
            doc.image(imgBuf, left, 24, { fit: [46, 46], align: 'center', valign: 'center' });
            logoDrawn = true;
            logoEndX = left + 56;
          }
        } catch {
          logoDrawn = false;
        }
      }

      if (!logoDrawn) {
        // Minimal, crisp typographic logo placeholder box
        doc.rect(left, 24, 42, 42).fill(primary);
        doc
          .rect(left + 2.5, 26.5, 37, 37)
          .strokeColor('#3B5A80')
          .lineWidth(0.5)
          .stroke();
        doc
          .font(F_DISPLAY)
          .fontSize(14)
          .fillColor('#FFFFFF')
          .text(getInitials(companyName), left, 37, {
            width: 42,
            align: 'center',
            lineBreak: false,
          });
        logoEndX = left + 53;
      }

      const compTextW = 262;
      doc
        .font(F_DISPLAY)
        .fontSize(17.5)
        .fillColor(INK)
        .text(companyName, logoEndX, 22, { width: compTextW });

      let compY = doc.y + 2;
      const compAddrLines = [
        safeStr(company.address),
        [safeStr(company.city), safeStr(company.state), safeStr(company.postalCode)]
          .filter(Boolean)
          .join(', '),
      ].filter(Boolean);

      doc.font(F_REG).fontSize(7.6).fillColor(BODY);
      if (compAddrLines.length > 0) {
        doc.text(compAddrLines.join('\n'), logoEndX, compY, {
          width: compTextW,
          lineGap: 1.5,
        });
        compY = doc.y + 2;
      }

      const contactParts = [safeStr(company.phone), safeStr(company.email)].filter(Boolean);
      if (contactParts.length > 0) {
        doc.font(F_REG).fontSize(7.5).fillColor(MUTED).text(contactParts.join('   |   '), logoEndX, compY, {
          width: compTextW,
        });
        compY = doc.y + 1.5;
      }
      if (safeStr(company.website)) {
        doc.font(F_REG).fontSize(7.5).fillColor(MUTED).text(safeStr(company.website), logoEndX, compY, {
          width: compTextW,
        });
        compY = doc.y + 1.5;
      }
      if (safeStr(company.gstin)) {
        doc
          .font(F_BOLD)
          .fontSize(7.5)
          .fillColor(NAVY_MID)
          .text(`GSTIN: ${safeStr(company.gstin)}`, logoEndX, compY + 1, {
            width: compTextW,
          });
        compY = doc.y;
      }

      // Right Header: QUOTATION Title & Highlighted Reference Block
      const rightColW = 198;
      const rightColX = right - rightColW;
      doc
        .font(F_DISPLAY)
        .fontSize(20)
        .fillColor(primary)
        .text('QUOTATION', rightColX, 20, {
          width: rightColW,
          align: 'right',
          characterSpacing: 1.8,
          lineBreak: false,
        });

      // Highlighted Quote Number Strip
      const qBoxY = 46;
      doc.rect(rightColX, qBoxY, rightColW, 20).fill(TINT);
      doc.rect(rightColX, qBoxY, 3, 20).fill(primary);
      doc
        .font(F_REG)
        .fontSize(6.6)
        .fillColor(MUTED)
        .text('QUOTATION NO.', rightColX + 8, qBoxY + 6.5, { width: 68, lineBreak: false });
      doc
        .font(F_BOLD)
        .fontSize(8.8)
        .fillColor(INK)
        .text(qDisplay, rightColX + 74, qBoxY + 5, {
          width: rightColW - 81,
          align: 'right',
          lineBreak: false,
        });

      // Aligned Quote Metadata Rows
      const metaRows: Array<[string, string]> = [
        ['Quotation Date', formatDateDisplay(safeStr(quote.quoteDate))],
        ['Valid Until', formatDateDisplay(safeStr(quote.validUntil))],
      ];
      if (safeStr(quote.referenceNumber)) {
        metaRows.push(['Reference No.', safeStr(quote.referenceNumber)]);
      }
      if (safeStr(quote.salespersonName)) {
        metaRows.push(['Salesperson', safeStr(quote.salespersonName)]);
      }

      let my = qBoxY + 24;
      for (const [label, value] of metaRows) {
        doc
          .font(F_REG)
          .fontSize(7.2)
          .fillColor(MUTED)
          .text(label, rightColX, my, { width: 78, align: 'right', lineBreak: false });
        doc
          .font(F_BOLD)
          .fontSize(7.4)
          .fillColor(INK)
          .text(value, rightColX + 84, my, {
            width: rightColW - 84,
            align: 'right',
            lineBreak: false,
          });
        my += 11;
      }

      let y = Math.max(compY, my, 74) + 9;
      doc.moveTo(left, y).lineTo(right, y).strokeColor(primary).lineWidth(1).stroke();
      y += 9;

      // ============================================================
      // 2. CUSTOMER & SHIPPING INFORMATION (TWO BALANCED COLUMNS)
      // ============================================================
      const colGap = 24;
      const infoW = (contentW - colGap) / 2;
      const shipX = left + infoW + colGap;

      // Section labels
      doc
        .font(F_BOLD)
        .fontSize(7)
        .fillColor(NAVY_MID)
        .text('BILL TO  /  QUOTED TO', left, y, { width: infoW, characterSpacing: 0.6 });
      doc
        .font(F_BOLD)
        .fontSize(7)
        .fillColor(NAVY_MID)
        .text('SHIP TO  /  PLACE OF SUPPLY', shipX, y, { width: infoW, characterSpacing: 0.6 });

      y += 11;
      doc.moveTo(left, y).lineTo(left + infoW, y).strokeColor(ROW_LINE).lineWidth(0.75).stroke();
      doc.moveTo(shipX, y).lineTo(shipX + infoW, y).strokeColor(ROW_LINE).lineWidth(0.75).stroke();
      y += 6;

      const infoStartY = y;

      // Left: Bill To
      let billY = infoStartY;
      const custCompany = safeStr(customer.companyName);
      const custName = safeStr(customer.name);
      doc
        .font(F_BOLD)
        .fontSize(9.5)
        .fillColor(INK)
        .text(custCompany || custName || '—', left, billY, { width: infoW });
      billY = doc.y + 1.5;

      if (custCompany && custName) {
        doc
          .font(F_REG)
          .fontSize(7.6)
          .fillColor(BODY)
          .text(`Attn: ${custName}`, left, billY, { width: infoW });
        billY = doc.y + 1.5;
      }

      const billAddr = [
        safeStr(customer.billingAddress),
        [safeStr(customer.city), safeStr(customer.state), safeStr(customer.postalCode)]
          .filter(Boolean)
          .join(', '),
      ].filter(Boolean);
      if (billAddr.length) {
        doc
          .font(F_REG)
          .fontSize(7.5)
          .fillColor(BODY)
          .text(billAddr.join('\n'), left, billY, { width: infoW, lineGap: 1.3 });
        billY = doc.y + 2;
      }

      const cContact: string[] = [];
      if (safeStr(customer.phone)) cContact.push(safeStr(customer.phone));
      if (safeStr(customer.email)) cContact.push(safeStr(customer.email));
      if (cContact.length) {
        doc
          .font(F_REG)
          .fontSize(7.3)
          .fillColor(MUTED)
          .text(cContact.join('   |   '), left, billY, { width: infoW });
        billY = doc.y + 1.5;
      }

      if (safeStr(customer.gstin)) {
        doc
          .font(F_BOLD)
          .fontSize(7.4)
          .fillColor(NAVY_MID)
          .text(`GSTIN: ${safeStr(customer.gstin)}`, left, billY + 1, { width: infoW });
        billY = doc.y;
      }

      // Right: Ship To / Place of Supply
      let shipY = infoStartY;
      const shipAddr = safeStr(customer.shippingAddress) || billAddr.join('\n') || 'Same as billing address';
      doc
        .font(F_REG)
        .fontSize(7.5)
        .fillColor(BODY)
        .text(shipAddr, shipX, shipY, { width: infoW, lineGap: 1.3 });
      shipY = doc.y + 5;

      const supplyState = safeStr(customer.state, safeStr(company.state, '—'));
      const supplyTypeLabel =
        quote.taxType === 'inter' ? 'Inter-state Supply (IGST)' : 'Intra-state Supply (CGST + SGST)';
      const gstTreatmentLabel =
        quote.gstMode === 'inclusive' ? 'Prices Inclusive of GST' : 'Prices Exclusive of GST';

      const supplyMeta: Array<[string, string]> = [
        ['State / Place of Supply', supplyState],
        ['Supply Type', supplyTypeLabel],
        ['GST Treatment', gstTreatmentLabel],
      ];
      for (const [k, v] of supplyMeta) {
        doc
          .font(F_REG)
          .fontSize(7.1)
          .fillColor(MUTED)
          .text(`${k}:`, shipX, shipY, { width: 92, lineBreak: false });
        doc
          .font(F_BOLD)
          .fontSize(7.2)
          .fillColor(INK)
          .text(v, shipX + 94, shipY, { width: infoW - 94 });
        shipY = doc.y + 1.5;
      }

      y = Math.max(billY, shipY) + 10;

      // ============================================================
      // 3. COMMERCIAL 10-COLUMN PRODUCT TABLE (total width = 527.28pt)
      // ============================================================
      const cols = {
        sr: { x: left, w: 18 },
        desc: { x: left + 18, w: 145 },
        sku: { x: left + 163, w: 52 },
        qty: { x: left + 215, w: 30 },
        unit: { x: left + 245, w: 36 },
        rate: { x: left + 281, w: 54 },
        disc: { x: left + 335, w: 42 },
        gst: { x: left + 377, w: 28 },
        taxable: { x: left + 405, w: 58 },
        total: { x: left + 463, w: 64.28 },
      };

      const drawTableHeader = (topY: number): number => {
        const h = 23;
        doc.rect(left, topY, contentW, h).fill(primary);
        doc.font(F_BOLD).fontSize(6.5).fillColor('#FFFFFF');
        const ty = topY + 7.5;
        doc.text('#', cols.sr.x + 2, ty, { width: cols.sr.w - 4, align: 'center', lineBreak: false });
        doc.text('ITEM / DESCRIPTION', cols.desc.x + 4, ty, { width: cols.desc.w - 6, lineBreak: false });
        doc.text('SKU', cols.sku.x + 2, ty, { width: cols.sku.w - 4, lineBreak: false });
        doc.text('QTY', cols.qty.x, ty, { width: cols.qty.w - 3, align: 'right', lineBreak: false });
        doc.text('UNIT', cols.unit.x, ty, { width: cols.unit.w, align: 'center', lineBreak: false });
        doc.text('UNIT PRICE', cols.rate.x, ty, { width: cols.rate.w - 3, align: 'right', lineBreak: false });
        doc.text('DISC.', cols.disc.x, ty, { width: cols.disc.w - 3, align: 'right', lineBreak: false });
        doc.text('GST', cols.gst.x, ty, { width: cols.gst.w - 3, align: 'right', lineBreak: false });
        doc.text('TAXABLE', cols.taxable.x, ty, { width: cols.taxable.w - 3, align: 'right', lineBreak: false });
        doc.text('TOTAL', cols.total.x, ty, { width: cols.total.w - 4, align: 'right', lineBreak: false });
        return topY + h;
      };

      y = drawTableHeader(y);

      const ensureSpace = (needed: number, redrawTable = false, contLabel = 'Continued') => {
        if (y + needed > PAGE_BOTTOM_LIMIT) {
          y = startContinuationPage(contLabel);
          if (redrawTable) {
            y = drawTableHeader(y);
          }
        }
      };

      if (items.length === 0) {
        doc.rect(left, y, contentW, 28).fill('#FFFFFF');
        doc
          .font(F_ITALIC)
          .fontSize(8)
          .fillColor(MUTED)
          .text('No line items added to this quotation.', left, y + 9, {
            width: contentW,
            align: 'center',
          });
        y += 28;
        doc.moveTo(left, y).lineTo(right, y).strokeColor(ROW_LINE).lineWidth(0.6).stroke();
      } else {
        items.forEach((item, index) => {
          const title = safeStr(item.name, 'Line Item');
          const hsn = safeStr(item.hsnCode);
          const desc = safeStr(item.description);
          const skuText = safeStr(item.sku, '—');

          // Measure exact wrapped cell height before drawing (Noto Sans has generous intrinsic leading)
          doc.font(F_BOLD).fontSize(7.5);
          const titleH = doc.heightOfString(title, { width: cols.desc.w - 8, lineGap: 0 });
          doc.font(F_REG).fontSize(6.3);
          const hsnH = hsn ? doc.heightOfString(`HSN/SAC: ${hsn}`, { width: cols.desc.w - 8, lineGap: 0 }) : 0;
          doc.font(F_REG).fontSize(6.6);
          const descH = desc ? doc.heightOfString(desc, { width: cols.desc.w - 8, lineGap: 0.2 }) : 0;
          doc.font(F_REG).fontSize(6.6);
          const skuH = doc.heightOfString(skuText, { width: cols.sku.w - 4, lineGap: 0 });

          const descBlockH = titleH + (hsn ? hsnH : 0) + (desc ? descH + 0.5 : 0);
          const rowH = Math.max(21, Math.max(descBlockH, skuH) + 8.5);

          ensureSpace(rowH + 3, true, 'Line Items (Continued)');

          if (index % 2 === 1) {
            doc.rect(left, y, contentW, rowH).fill(ALT_ROW);
          }

          const ty = y + 4.2;

          // Serial Number
          doc
            .font(F_REG)
            .fontSize(7.0)
            .fillColor(MUTED)
            .text(String(index + 1), cols.sr.x + 2, ty, {
              width: cols.sr.w - 4,
              align: 'center',
              lineBreak: false,
            });

          // Item Name + HSN + Description
          let dy = ty;
          doc
            .font(F_BOLD)
            .fontSize(7.5)
            .fillColor(INK)
            .text(title, cols.desc.x + 4, dy, { width: cols.desc.w - 8, lineGap: 0 });
          dy += titleH;
          if (hsn) {
            doc
              .font(F_REG)
              .fontSize(6.3)
              .fillColor(MUTED)
              .text(`HSN/SAC: ${hsn}`, cols.desc.x + 4, dy, { width: cols.desc.w - 8, lineGap: 0 });
            dy += hsnH;
          }
          if (desc) {
            doc
              .font(F_REG)
              .fontSize(6.6)
              .fillColor(BODY)
              .text(desc, cols.desc.x + 4, dy + 0.5, { width: cols.desc.w - 8, lineGap: 0.2 });
          }

          // SKU
          doc
            .font(F_REG)
            .fontSize(6.6)
            .fillColor(BODY)
            .text(skuText, cols.sku.x + 2, ty, { width: cols.sku.w - 4 });

          // Qty
          const qtyVal = Number(item.qty) || 0;
          const qtyText = Number.isInteger(qtyVal) ? String(qtyVal) : qtyVal.toFixed(2);
          drawFittedRight(qtyText, cols.qty.x, ty, cols.qty.w - 3, F_REG, 7.2, BODY);

          // Unit
          doc
            .font(F_REG)
            .fontSize(6.8)
            .fillColor(MUTED)
            .text(safeStr(item.unit, '—'), cols.unit.x, ty + 0.3, {
              width: cols.unit.w,
              align: 'center',
              lineBreak: false,
            });

          // Unit Price
          drawFittedRight(
            money(Number(item.unitPrice) || 0),
            cols.rate.x,
            ty,
            cols.rate.w - 3,
            F_REG,
            7.1,
            BODY
          );

          // Discount
          const discAmt = Number(item.lineDiscount) || 0;
          const discText =
            discAmt > 0
              ? item.discountType === 'percent'
                ? `${Number(item.discountValue) || 0}%`
                : money(discAmt)
              : '—';
          drawFittedRight(discText, cols.disc.x, ty, cols.disc.w - 3, F_REG, 7.0, discAmt > 0 ? BODY : MUTED);

          // GST %
          drawFittedRight(
            `${Number(item.gstRate) || 0}%`,
            cols.gst.x,
            ty,
            cols.gst.w - 3,
            F_REG,
            7.0,
            BODY
          );

          // Taxable
          drawFittedRight(
            money(Number(item.lineTaxable) || 0),
            cols.taxable.x,
            ty,
            cols.taxable.w - 3,
            F_REG,
            7.1,
            BODY
          );

          // Line Total
          drawFittedRight(
            money(Number(item.lineTotal) || 0),
            cols.total.x,
            ty,
            cols.total.w - 4,
            F_BOLD,
            7.2,
            INK
          );

          y += rowH;
          doc.moveTo(left, y).lineTo(right, y).strokeColor(ROW_LINE).lineWidth(0.5).stroke();
        });
      }

      // Closing accent rule under product table
      doc.moveTo(left, y).lineTo(right, y).strokeColor(primary).lineWidth(0.9).stroke();
      y += 11;

      // ============================================================
      // 4. GST BREAKDOWN TABLE & FINANCIAL SUMMARY
      // ============================================================
      const slabs = Array.isArray(totals.taxSlabs) ? totals.taxSlabs : [];
      const grandTotal = Number(totals.grandTotal) || 0;

      // Pre-compute needed height for Summary block so it stays intact
      const taxTableH = slabs.length > 0 ? 11 + 18 + slabs.length * 16 + 10 : 0;
      const wordsStr = amountInWords(grandTotal, currency);
      doc.font(F_BOLD).fontSize(7.4);
      const wordsTextH = doc.heightOfString(wordsStr, { width: 300 - 16, lineGap: 1.5 });
      const wordsBoxH = wordsTextH + 22;
      const leftSummaryH = taxTableH + wordsBoxH;

      const summaryRows: Array<[string, string]> = [
        ['Subtotal', money(Number(totals.subtotal) || 0)],
      ];
      if ((Number(totals.totalDiscount) || 0) > 0) {
        summaryRows.push(['Total Discount', `- ${money(Number(totals.totalDiscount) || 0)}`]);
      }
      summaryRows.push(['Taxable Amount', money(Number(totals.taxableAmount) || 0)]);
      if (quote.taxType === 'inter') {
        summaryRows.push(['IGST', money(Number(totals.igst) || 0)]);
      } else {
        summaryRows.push(['CGST', money(Number(totals.cgst) || 0)]);
        summaryRows.push(['SGST', money(Number(totals.sgst) || 0)]);
      }
      if (Math.abs(Number(totals.roundOff) || 0) >= 0.005) {
        const ro = Number(totals.roundOff) || 0;
        summaryRows.push(['Round Off', `${ro >= 0 ? '+' : '-'} ${money(Math.abs(ro))}`]);
      }
      const rightSummaryH = summaryRows.length * 15.5 + 34;

      ensureSpace(Math.max(leftSummaryH, rightSummaryH) + 8, false, 'Financial Summary');

      const summaryTopY = y;
      const leftSumW = 300;
      const rightSumX = left + leftSumW + 20;
      const rightSumW = right - rightSumX; // 207.28

      // Left: Separate GST Breakdown Table (shows all columns: Rate, Taxable, CGST, SGST, IGST, Total Tax)
      let ly = summaryTopY;
      if (slabs.length > 0) {
        doc
          .font(F_BOLD)
          .fontSize(6.8)
          .fillColor(NAVY_MID)
          .text('GST BREAKDOWN SUMMARY', left, ly, { width: leftSumW, characterSpacing: 0.5 });
        ly += 11;

        const sc = {
          rate: { x: left, w: 34 },
          taxable: { x: left + 34, w: 62 },
          cgst: { x: left + 96, w: 50 },
          sgst: { x: left + 146, w: 50 },
          igst: { x: left + 196, w: 50 },
          tax: { x: left + 246, w: 54 },
        };

        doc.rect(left, ly, leftSumW, 18).fill(TINT);
        doc.moveTo(left, ly).lineTo(left + leftSumW, ly).strokeColor(RULE).lineWidth(0.5).stroke();
        doc.font(F_BOLD).fontSize(6.3).fillColor(NAVY_MID);
        doc.text('RATE', sc.rate.x + 4, ly + 6, { width: sc.rate.w - 4, lineBreak: false });
        doc.text('TAXABLE', sc.taxable.x, ly + 6, { width: sc.taxable.w - 3, align: 'right', lineBreak: false });
        doc.text('CGST', sc.cgst.x, ly + 6, { width: sc.cgst.w - 3, align: 'right', lineBreak: false });
        doc.text('SGST', sc.sgst.x, ly + 6, { width: sc.sgst.w - 3, align: 'right', lineBreak: false });
        doc.text('IGST', sc.igst.x, ly + 6, { width: sc.igst.w - 3, align: 'right', lineBreak: false });
        doc.text('TOTAL TAX', sc.tax.x, ly + 6, { width: sc.tax.w - 4, align: 'right', lineBreak: false });
        ly += 18;
        doc.moveTo(left, ly).lineTo(left + leftSumW, ly).strokeColor(RULE).lineWidth(0.5).stroke();

        for (const s of slabs) {
          doc
            .font(F_REG)
            .fontSize(6.8)
            .fillColor(BODY)
            .text(`${s.rate}%`, sc.rate.x + 4, ly + 4.5, { width: sc.rate.w - 4, lineBreak: false });
          drawFittedRight(money(s.taxable), sc.taxable.x, ly + 4.5, sc.taxable.w - 3, F_REG, 6.7, BODY);
          drawFittedRight(
            s.cgst > 0 ? money(s.cgst) : '—',
            sc.cgst.x,
            ly + 4.5,
            sc.cgst.w - 3,
            F_REG,
            6.7,
            s.cgst > 0 ? BODY : MUTED
          );
          drawFittedRight(
            s.sgst > 0 ? money(s.sgst) : '—',
            sc.sgst.x,
            ly + 4.5,
            sc.sgst.w - 3,
            F_REG,
            6.7,
            s.sgst > 0 ? BODY : MUTED
          );
          drawFittedRight(
            s.igst > 0 ? money(s.igst) : '—',
            sc.igst.x,
            ly + 4.5,
            sc.igst.w - 3,
            F_REG,
            6.7,
            s.igst > 0 ? BODY : MUTED
          );
          drawFittedRight(money(s.totalTax), sc.tax.x, ly + 4.5, sc.tax.w - 4, F_BOLD, 6.7, INK);
          ly += 16;
          doc.moveTo(left, ly).lineTo(left + leftSumW, ly).strokeColor(ROW_LINE).lineWidth(0.5).stroke();
        }
        ly += 10;
      }

      // Amount in Words Box
      doc.rect(left, ly, leftSumW, wordsBoxH).fill(TINT);
      doc.rect(left, ly, leftSumW, wordsBoxH).strokeColor(ROW_LINE).lineWidth(0.6).stroke();
      doc
        .font(F_BOLD)
        .fontSize(6.2)
        .fillColor(MUTED)
        .text('AMOUNT IN WORDS', left + 8, ly + 6, { width: leftSumW - 16, characterSpacing: 0.5 });
      doc
        .font(F_BOLD)
        .fontSize(7.4)
        .fillColor(INK)
        .text(wordsStr, left + 8, ly + 16, { width: leftSumW - 16, lineGap: 1.5 });
      ly += wordsBoxH;

      // Right: Price Summary Ledger
      let ry = summaryTopY;
      for (const [label, value] of summaryRows) {
        const isDiscount = label === 'Total Discount';
        const isTaxable = label === 'Taxable Amount';
        if (isTaxable) {
          doc
            .moveTo(rightSumX, ry - 1.5)
            .lineTo(right, ry - 1.5)
            .strokeColor(ROW_LINE)
            .lineWidth(0.5)
            .stroke();
          ry += 2;
        }
        doc
          .font(isTaxable ? F_BOLD : F_REG)
          .fontSize(7.6)
          .fillColor(isTaxable ? INK : BODY)
          .text(label, rightSumX, ry, { width: 92, lineBreak: false });
        drawFittedRight(
          value,
          rightSumX + 92,
          ry,
          rightSumW - 92,
          isTaxable ? F_BOLD : F_REG,
          7.7,
          isDiscount ? '#047857' : isTaxable ? INK : BODY
        );
        ry += 15;
      }

      ry += 4;
      // Prominent Deep Navy Grand Total Banner
      const gtH = 29;
      doc.rect(rightSumX, ry, rightSumW, gtH).fill(primary);
      doc
        .font(F_BOLD)
        .fontSize(8.2)
        .fillColor('#E2E8F0')
        .text('GRAND TOTAL', rightSumX + 10, ry + 10, {
          width: 78,
          characterSpacing: 0.4,
          lineBreak: false,
        });
      drawFittedRight(
        money(grandTotal),
        rightSumX + 86,
        ry + 8.2,
        rightSumW - 96,
        F_BOLD,
        10.5,
        '#FFFFFF'
      );
      ry += gtH;

      y = Math.max(ly, ry) + 12;

      // ============================================================
      // 5. TERMS & CONDITIONS, BANK DETAILS & ADDITIONAL NOTES
      // ============================================================
      const hasBank = Boolean(
        safeStr(company.bankName) || safeStr(company.accountNumber) || safeStr(company.ifscCode)
      );

      const termsSections: Array<[string, string]> = [];
      if (safeStr(quote.paymentTerms)) termsSections.push(['PAYMENT TERMS', safeStr(quote.paymentTerms)]);
      if (safeStr(quote.deliveryTerms)) termsSections.push(['DELIVERY TERMS', safeStr(quote.deliveryTerms)]);
      if (safeStr(quote.warrantyInfo)) termsSections.push(['WARRANTY', safeStr(quote.warrantyInfo)]);
      if (safeStr(quote.termsAndConditions)) {
        termsSections.push(['TERMS AND CONDITIONS', safeStr(quote.termsAndConditions)]);
      }
      const combinedNotes = [safeStr(quote.notes), safeStr(quote.additionalInstructions)]
        .filter(Boolean)
        .join('\n');
      if (combinedNotes) {
        termsSections.push(['ADDITIONAL NOTES', combinedNotes]);
      }

      let sigCanFitBesideTerms = false;
      let rightColBottomY = y;
      let bankPageIdxGlobal = -1;

      if (hasBank || termsSections.length > 0) {
        const yBeforeTerms = y;
        ensureSpace(56, false, 'Terms & Conditions');
        // Only draw section divider if we did NOT just break onto a fresh continuation page (which already has a top rule)
        if (y === yBeforeTerms) {
          doc.moveTo(left, y).lineTo(right, y).strokeColor(RULE).lineWidth(0.75).stroke();
          y += 9;
        }

        const bankW = 198;
        const bankX = right - bankW;
        const termsColW = hasBank ? contentW - bankW - 22 : contentW;
        const termsStartY = y;

        // Draw bank details panel neatly on right if configured
        let bankEndY = termsStartY;
        let bankPageIdx = -1;
        if (hasBank) {
          const bankLines: Array<[string, string]> = [];
          if (safeStr(company.bankName)) bankLines.push(['Bank', safeStr(company.bankName)]);
          if (safeStr(company.accountName)) bankLines.push(['A/C Name', safeStr(company.accountName)]);
          if (safeStr(company.accountNumber)) bankLines.push(['A/C No.', safeStr(company.accountNumber)]);
          if (safeStr(company.ifscCode)) bankLines.push(['IFSC', safeStr(company.ifscCode)]);
          if (safeStr(company.branch)) bankLines.push(['Branch', safeStr(company.branch)]);

          // Measure exact wrapped height so bank box border never clips long names/branches
          const measuredHeights = bankLines.map(([k, v]) => {
            doc.font(k === 'A/C No.' || k === 'IFSC' ? F_BOLD : F_REG).fontSize(6.8);
            return Math.max(10.8, doc.heightOfString(v, { width: bankW - 64, lineGap: 0 }) + 1.5);
          });
          const bankBoxH = 19 + measuredHeights.reduce((a, b) => a + b, 0) + 4;
          if (termsStartY + bankBoxH > PAGE_BOTTOM_LIMIT) {
            y = startContinuationPage('Terms & Conditions');
          }
          bankPageIdx = doc.bufferedPageRange().count - 1;
          bankPageIdxGlobal = bankPageIdx;
          const drawBankTopY = y;
          doc.rect(bankX, drawBankTopY, bankW, bankBoxH).fill(TINT);
          doc.rect(bankX, drawBankTopY, bankW, bankBoxH).strokeColor(ROW_LINE).lineWidth(0.6).stroke();
          doc
            .font(F_BOLD)
            .fontSize(6.5)
            .fillColor(NAVY_MID)
            .text('BANK DETAILS', bankX + 10, drawBankTopY + 6, {
              width: bankW - 20,
              characterSpacing: 0.5,
            });
          let by = drawBankTopY + 18;
          bankLines.forEach(([k, v], i) => {
            doc
              .font(F_REG)
              .fontSize(6.7)
              .fillColor(MUTED)
              .text(`${k}:`, bankX + 10, by, { width: 44, lineBreak: false });
            doc
              .font(k === 'A/C No.' || k === 'IFSC' ? F_BOLD : F_REG)
              .fontSize(6.8)
              .fillColor(INK)
              .text(v, bankX + 54, by, { width: bankW - 64, lineGap: 0 });
            by += measuredHeights[i];
          });
          bankEndY = drawBankTopY + bankBoxH;
          rightColBottomY = bankEndY;
        }

        // Draw terms sections gracefully; only expand past bank column once past bank box AND leave space for signatory
        const sigReserveH = 62;
        let activeTermsW = hasBank ? termsColW : contentW;
        let expandedFullWidth = false;
        for (const [heading, body] of termsSections) {
          const curPageIdx = doc.bufferedPageRange().count - 1;
          // If staying in left column leaves clean room on same page for the signatory below Bank Details, keep left width
          const keepRightForSig =
            hasBank &&
            curPageIdx === bankPageIdx &&
            bankEndY + sigReserveH + 10 <= PAGE_BOTTOM_LIMIT;
          if (hasBank && (curPageIdx > bankPageIdx || (!keepRightForSig && y > bankEndY + 4))) {
            activeTermsW = contentW;
            expandedFullWidth = true;
          }
          doc.font(F_BOLD).fontSize(6.4);
          const headingH = 8.5;
          doc.font(F_REG).fontSize(6.9);
          const bodyLines = body.split('\n');

          // Ensure heading + at least first line fit together (prevents orphan heading!)
          const firstLineH = doc.heightOfString(bodyLines[0] || '', { width: activeTermsW, lineGap: 0.5 });
          if (y + headingH + firstLineH + 4 > PAGE_BOTTOM_LIMIT) {
            y = startContinuationPage('Terms & Conditions (Continued)');
            activeTermsW = contentW;
            expandedFullWidth = true;
          }

          doc
            .font(F_BOLD)
            .fontSize(6.3)
            .fillColor(NAVY_MID)
            .text(heading, left, y, { width: activeTermsW, characterSpacing: 0.5 });
          y += 8.5;

          doc.font(F_REG).fontSize(6.9).fillColor(BODY);
          for (const rawLine of bodyLines) {
            const line = rawLine.trim();
            if (!line) {
              y += 2;
              continue;
            }
            const lh = doc.heightOfString(line, { width: activeTermsW, lineGap: 0.5 });
            if (y + lh > PAGE_BOTTOM_LIMIT) {
              y = startContinuationPage('Terms & Conditions (Continued)');
              activeTermsW = contentW;
              expandedFullWidth = true;
            }
            doc.font(F_REG).fontSize(6.9).fillColor(BODY).text(line, left, y, {
              width: activeTermsW,
              lineGap: 0.5,
            });
            y = doc.y + 0.6;
          }
          y += 4.5;
        }

        const finalPageIdx = doc.bufferedPageRange().count - 1;
        if (hasBank && finalPageIdx === bankPageIdx) {
          if (!expandedFullWidth && bankEndY + sigReserveH + 8 <= PAGE_BOTTOM_LIMIT) {
            sigCanFitBesideTerms = true;
          } else {
            y = Math.max(y, bankEndY + 6);
          }
        }
      }

      // ============================================================
      // 6. AUTHORIZED SIGNATORY (BOTTOM RIGHT — NEVER INVENTS A NAME)
      // ============================================================
      const sigBlockH = 58;
      const curPageAfterTerms = doc.bufferedPageRange().count - 1;
      let sigTopY: number;

      if (sigCanFitBesideTerms && curPageAfterTerms === bankPageIdxGlobal) {
        // Place cleanly beneath Bank Details alongside the left terms column — zero overlap, zero orphan page!
        sigTopY = Math.max(rightColBottomY + 14, PAGE_BOTTOM_LIMIT - sigBlockH);
      } else {
        if (y + sigBlockH > PAGE_BOTTOM_LIMIT) {
          y = startContinuationPage('Authorization');
        }
        // Keep close and balanced on sparse continuation pages; anchor neatly near bottom on filled pages
        sigTopY =
          y > PAGE_BOTTOM_LIMIT - 210
            ? Math.min(PAGE_BOTTOM_LIMIT - 52, Math.max(y + 8, PAGE_BOTTOM_LIMIT - sigBlockH))
            : y + 24;
      }

      const sigW = 186;
      const sigX = right - sigW;

      doc
        .font(F_REG)
        .fontSize(7.6)
        .fillColor(BODY)
        .text(`For ${companyName}`, sigX, sigTopY, {
          width: sigW,
          align: 'center',
          lineBreak: false,
        });

      // Generous blank space for real handwritten or digital signature (no invented name)
      const sigLineY = sigTopY + 38;
      doc
        .moveTo(sigX + 16, sigLineY)
        .lineTo(right - 16, sigLineY)
        .strokeColor('#64748B')
        .lineWidth(0.7)
        .stroke();

      doc
        .font(F_BOLD)
        .fontSize(7.9)
        .fillColor(INK)
        .text('Authorized Signatory', sigX, sigLineY + 5, {
          width: sigW,
          align: 'center',
          lineBreak: false,
        });

      // ============================================================
      // 7. CONSISTENT FOOTER ACROSS EVERY PAGE (ZERO EXTRA BLANK PAGES)
      // ============================================================
      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      for (let i = 0; i < totalPages; i++) {
        doc.switchToPage(range.start + i);
        // Guarantee bottom margin is zero on each page before drawing footer
        doc.page.margins.bottom = 0;

        doc
          .moveTo(left, FOOTER_LINE_Y)
          .lineTo(right, FOOTER_LINE_Y)
          .strokeColor(RULE)
          .lineWidth(0.5)
          .stroke();

        doc.font(F_BOLD).fontSize(6.9).fillColor(NAVY_MID);
        const footerCompW = Math.min(180, doc.widthOfString(companyName));
        doc.text(companyName, left, FOOTER_LINE_Y + 7, {
          width: footerCompW + 4,
          ellipsis: true,
          lineBreak: false,
        });

        const sepX = left + footerCompW + 7;
        doc
          .font(F_REG)
          .fontSize(6.9)
          .fillColor(MUTED)
          .text(
            `|   ${qDisplay}   |   Computer-generated commercial quotation`,
            sepX,
            FOOTER_LINE_Y + 7,
            { width: Math.max(120, right - 90 - sepX), lineBreak: false }
          );

        doc
          .font(F_BOLD)
          .fontSize(6.9)
          .fillColor(MUTED)
          .text(`Page ${i + 1} of ${totalPages}`, right - 85, FOOTER_LINE_Y + 7, {
            width: 85,
            align: 'right',
            lineBreak: false,
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
