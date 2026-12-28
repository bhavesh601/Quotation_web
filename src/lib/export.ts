import * as XLSX from 'xlsx';
import type { CompanySettings, QuotationRecord } from '../types/index.ts';

export function exportRowsToExcel(
  rows: Record<string, string | number | boolean>[],
  fileName: string,
  sheetName = 'Sheet1'
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportRowsToCsv(
  rows: Record<string, string | number | boolean>[],
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadProductImportTemplate(): void {
  const sample = [
    {
      Name: 'Industrial Servo Drive 2.2kW',
      SKU: 'IND-SD-220',
      'HSN Code': '8504',
      Description: 'Three-phase programmable AC servo drive with RS-485 interface',
      Category: 'Automation Hardware',
      Unit: 'Pieces',
      'Unit Price': 28500,
      'GST Rate': 18,
      Status: 'active',
    },
    {
      Name: 'Annual Preventive Maintenance',
      SKU: 'SRV-AMC-01',
      'HSN Code': '998719',
      Description: 'Four scheduled on-site inspections with remote diagnostics',
      Category: 'Services',
      Unit: 'Services',
      'Unit Price': 15000,
      'GST Rate': 18,
      Status: 'active',
    },
  ];
  exportRowsToExcel(sample, 'QuoteLedger_Product_Template.xlsx', 'Products');
}

export function buildPdfRequestPayload(
  company: Partial<CompanySettings>,
  quote: Partial<QuotationRecord>
) {
  return {
    company: {
      companyName: company.companyName || 'Veera it',
      logoDataUrl: company.logoDataUrl || '',
      address: company.address || '',
      city: company.city || '',
      state: company.state || 'Maharashtra',
      postalCode: company.postalCode || '',
      email: company.email || '',
      phone: company.phone || '',
      website: company.website || '',
      gstin: company.gstin || '',
      bankName: company.bankName || '',
      accountName: company.accountName || '',
      accountNumber: company.accountNumber || '',
      ifscCode: company.ifscCode || '',
      branch: company.branch || '',
      currency: company.currency || 'INR',
      accentColor: company.accentColor || '#0F2744',
    },
    quotation: {
      quoteNumber: quote.quoteNumber || 'DRAFT',
      revisionNumber: quote.revisionNumber || 1,
      quoteDate: quote.quoteDate || '',
      validUntil: quote.validUntil || '',
      referenceNumber: quote.referenceNumber || '',
      salespersonName: quote.salespersonName || '',
      taxType: quote.taxType || 'intra',
      gstMode: quote.gstMode || 'exclusive',
      customerSnapshot: quote.customerSnapshot || {
        name: '',
        companyName: '',
        email: '',
        phone: '',
        billingAddress: '',
        shippingAddress: '',
        gstin: '',
        state: '',
        city: '',
        postalCode: '',
      },
      items: quote.items || [],
      totals: quote.totals || {},
      paymentTerms: quote.paymentTerms || '',
      deliveryTerms: quote.deliveryTerms || '',
      warrantyInfo: quote.warrantyInfo || '',
      notes: quote.notes || '',
      termsAndConditions: quote.termsAndConditions || '',
      additionalInstructions: quote.additionalInstructions || '',
    },
  };
}

export async function downloadQuotationPdf(
  company: Partial<CompanySettings>,
  quote: Partial<QuotationRecord>
): Promise<void> {
  const payload = buildPdfRequestPayload(company, quote);
  const res = await fetch('/api/quotations/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'PDF generation failed.' }));
    throw new Error(err.error || 'PDF generation failed.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const qNum = (quote.quoteNumber || 'Quotation').replace(/[^a-zA-Z0-9_-]/g, '_');
  const rev = Number(quote.revisionNumber) || 1;
  a.href = url;
  a.download = rev > 1 ? `${qNum}-Rev${rev}.pdf` : `${qNum}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
