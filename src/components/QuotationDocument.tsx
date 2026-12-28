import React from 'react';
import {
  amountInWords,
  formatCurrency,
  type ComputedQuotationLine,
  type CurrencyCode,
  type GstMode,
  type QuotationTotals,
  type TaxType,
} from '../lib/money.ts';
import type { CompanySettings, CustomerSnapshot } from '../types/index.ts';

export interface QuotationDocumentProps {
  company: Partial<CompanySettings>;
  quoteNumber: string;
  revisionNumber?: number;
  quoteDate: string;
  validUntil: string;
  referenceNumber?: string;
  salespersonName?: string;
  customer: Partial<CustomerSnapshot>;
  taxType: TaxType;
  gstMode: GstMode;
  items: ComputedQuotationLine[];
  totals: QuotationTotals;
  paymentTerms?: string;
  deliveryTerms?: string;
  warrantyInfo?: string;
  notes?: string;
  termsAndConditions?: string;
  additionalInstructions?: string;
}

const DEFAULT_COMPANY_NAME = 'Veera it';
const NAVY = '#0F2744';

function formatDateDisplay(iso: string): string {
  const clean = (iso || '').trim();
  if (!clean) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = Number(match[2]) - 1;
  return `${match[3]} ${months[mIdx] || match[2]} ${match[1]}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VI';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function resolvePrimary(accent?: string): string {
  if (accent && /^#[0-9a-fA-F]{6}$/.test(accent.trim()) && accent.trim().toUpperCase() !== '#1E40AF') {
    return accent.trim();
  }
  return NAVY;
}

export function QuotationDocument({
  company,
  quoteNumber,
  revisionNumber = 1,
  quoteDate,
  validUntil,
  referenceNumber,
  salespersonName,
  customer,
  taxType,
  gstMode,
  items,
  totals,
  paymentTerms,
  deliveryTerms,
  warrantyInfo,
  notes,
  termsAndConditions,
  additionalInstructions,
}: QuotationDocumentProps) {
  const currency: CurrencyCode = company.currency || 'INR';
  const primary = resolvePrimary(company.accentColor);
  const companyName = (company.companyName || '').trim() || DEFAULT_COMPANY_NAME;
  const qDisplay = revisionNumber > 1 ? `${quoteNumber} (Rev ${revisionNumber})` : quoteNumber;

  const compAddress = [
    company.address,
    [company.city, company.state, company.postalCode].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const custAddress = [
    customer.billingAddress,
    [customer.city, customer.state, customer.postalCode].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const hasBank = Boolean(company.bankName || company.accountNumber || company.ifscCode);
  const combinedNotes = [notes?.trim(), additionalInstructions?.trim()].filter(Boolean).join('\n');
  const hasTerms = Boolean(paymentTerms || deliveryTerms || warrantyInfo || termsAndConditions || combinedNotes);

  return (
    <div className="print-document bg-white border border-slate-200 rounded-sm overflow-hidden text-slate-900 max-w-4xl mx-auto">
      {/* Top Corporate Accent Rule */}
      <div className="h-1.5 w-full" style={{ backgroundColor: primary }} />

      <div className="p-6 sm:p-9 space-y-6">
        {/* Header */}
        <div
          className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pb-5 border-b"
          style={{ borderColor: primary }}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            {company.logoDataUrl ? (
              <img
                src={company.logoDataUrl}
                alt={companyName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain border border-slate-200 p-1 shrink-0"
              />
            ) : (
              <div
                className="w-11 h-11 flex items-center justify-center shrink-0 text-white font-display font-bold text-sm tracking-wide border"
                style={{ backgroundColor: primary, borderColor: '#3B5A80' }}
                aria-label={`${companyName} logo placeholder`}
              >
                <span className="border border-white/25 w-[38px] h-[38px] flex items-center justify-center">
                  {getInitials(companyName)}
                </span>
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold text-slate-900 leading-tight tracking-tight">
                {companyName}
              </h2>
              {compAddress && (
                <p className="text-[11px] text-slate-700 whitespace-pre-line mt-1 leading-relaxed">
                  {compAddress}
                </p>
              )}
              {(company.phone || company.email) && (
                <p className="text-[11px] text-slate-500 mt-1">
                  {[company.phone, company.email].filter(Boolean).join('   |   ')}
                </p>
              )}
              {company.website && <p className="text-[11px] text-slate-500 mt-0.5">{company.website}</p>}
              {company.gstin && (
                <p className="text-[11px] font-mono font-semibold text-[#1E3A5F] mt-1">
                  GSTIN: {company.gstin}
                </p>
              )}
            </div>
          </div>

          <div className="sm:w-64 sm:text-right shrink-0 space-y-2">
            <p
              className="font-display text-2xl font-bold tracking-[0.12em] leading-none"
              style={{ color: primary }}
            >
              QUOTATION
            </p>
            <div
              className="flex items-center justify-between bg-[#F4F6F9] px-2.5 py-1.5"
              style={{ borderLeft: `3px solid ${primary}` }}
            >
              <span className="text-[9.5px] tracking-wider uppercase text-slate-500 font-medium">
                Quotation No.
              </span>
              <span className="font-mono text-xs font-bold text-slate-900">{qDisplay}</span>
            </div>
            <dl className="space-y-1 text-[11px]">
              <div className="flex justify-between sm:justify-end gap-3">
                <dt className="text-slate-500">Quotation Date</dt>
                <dd className="font-semibold text-slate-900 tabular-nums w-28 text-right">
                  {formatDateDisplay(quoteDate)}
                </dd>
              </div>
              <div className="flex justify-between sm:justify-end gap-3">
                <dt className="text-slate-500">Valid Until</dt>
                <dd className="font-semibold text-slate-900 tabular-nums w-28 text-right">
                  {formatDateDisplay(validUntil)}
                </dd>
              </div>
              {referenceNumber && (
                <div className="flex justify-between sm:justify-end gap-3">
                  <dt className="text-slate-500">Reference No.</dt>
                  <dd className="font-mono font-semibold text-slate-900 w-28 text-right truncate">
                    {referenceNumber}
                  </dd>
                </div>
              )}
              {salespersonName && (
                <div className="flex justify-between sm:justify-end gap-3">
                  <dt className="text-slate-500">Salesperson</dt>
                  <dd className="font-semibold text-slate-900 w-28 text-right truncate">
                    {salespersonName}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        {/* Bill To / Ship To Grid */}
        <div className="grid sm:grid-cols-2 gap-6 text-[11px]">
          <div>
            <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px] pb-1 border-b border-slate-200 mb-2">
              Bill To / Quoted To
            </p>
            <p className="text-xs font-bold text-slate-900">
              {customer.companyName || customer.name || '—'}
            </p>
            {customer.companyName && customer.name && (
              <p className="text-slate-700 mt-0.5">Attn: {customer.name}</p>
            )}
            {custAddress && (
              <p className="text-slate-700 whitespace-pre-line mt-1 leading-relaxed">{custAddress}</p>
            )}
            {(customer.phone || customer.email) && (
              <p className="text-slate-500 mt-1">
                {[customer.phone, customer.email].filter(Boolean).join('   |   ')}
              </p>
            )}
            {customer.gstin && (
              <p className="font-mono font-semibold text-[#1E3A5F] mt-1">GSTIN: {customer.gstin}</p>
            )}
          </div>

          <div>
            <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px] pb-1 border-b border-slate-200 mb-2">
              Ship To / Place of Supply
            </p>
            <p className="text-slate-700 whitespace-pre-line leading-relaxed">
              {customer.shippingAddress || custAddress || 'Same as billing address'}
            </p>
            <dl className="mt-2 space-y-0.5">
              <div className="flex gap-2">
                <dt className="text-slate-500 w-32 shrink-0">State / Place of Supply:</dt>
                <dd className="font-semibold text-slate-900">
                  {customer.state || company.state || '—'}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-slate-500 w-32 shrink-0">Supply Type:</dt>
                <dd className="font-semibold text-slate-900">
                  {taxType === 'inter'
                    ? 'Inter-state Supply (IGST)'
                    : 'Intra-state Supply (CGST + SGST)'}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-slate-500 w-32 shrink-0">GST Treatment:</dt>
                <dd className="font-semibold text-slate-900">
                  {gstMode === 'inclusive' ? 'Prices Inclusive of GST' : 'Prices Exclusive of GST'}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* 10-Column Commercial Product Table */}
        <div className="overflow-x-auto border-b" style={{ borderColor: primary }}>
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="text-white text-left" style={{ backgroundColor: primary }}>
                <th className="py-2 px-2 font-semibold text-center text-[9.5px] tracking-wider w-7">#</th>
                <th className="py-2 px-2 font-semibold text-[9.5px] tracking-wider min-w-[160px]">
                  ITEM / DESCRIPTION
                </th>
                <th className="py-2 px-2 font-semibold text-[9.5px] tracking-wider whitespace-nowrap">
                  SKU
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  QTY
                </th>
                <th className="py-2 px-2 font-semibold text-center text-[9.5px] tracking-wider whitespace-nowrap">
                  UNIT
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  UNIT PRICE
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  DISC.
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  GST
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  TAXABLE
                </th>
                <th className="py-2 px-2 font-semibold text-right text-[9.5px] tracking-wider whitespace-nowrap">
                  TOTAL
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-6 text-center text-slate-400 italic">
                    No line items added to this quotation.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr
                    key={item.id || idx}
                    className={`align-top ${idx % 2 === 1 ? 'bg-slate-50/80' : 'bg-white'}`}
                  >
                    <td className="py-2 px-2 text-center text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="py-2 px-2">
                      <p className="font-semibold text-slate-900 leading-snug">{item.name}</p>
                      {item.hsnCode && (
                        <p className="text-[10px] text-slate-500 mt-0.5">HSN/SAC: {item.hsnCode}</p>
                      )}
                      {item.description && (
                        <p className="text-[10px] text-slate-600 mt-0.5 leading-relaxed">
                          {item.description}
                        </p>
                      )}
                    </td>
                    <td className="py-2 px-2 font-mono text-[10px] text-slate-700 whitespace-nowrap">
                      {item.sku || '—'}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {Number.isInteger(item.qty) ? item.qty : item.qty.toFixed(2)}
                    </td>
                    <td className="py-2 px-2 text-center text-slate-500 whitespace-nowrap">
                      {item.unit || '—'}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCurrency(item.unitPrice, currency)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {item.lineDiscount > 0
                        ? item.discountType === 'percent'
                          ? `${item.discountValue}%`
                          : formatCurrency(item.lineDiscount, currency)
                        : '—'}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {item.gstRate}%
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCurrency(item.lineTaxable, currency)}
                    </td>
                    <td className="py-2 px-2 text-right font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCurrency(item.lineTotal, currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* GST Breakdown & Financial Summary */}
        <div className="grid md:grid-cols-12 gap-6 pt-1">
          <div className="md:col-span-7 space-y-3">
            {totals.taxSlabs && totals.taxSlabs.length > 0 && (
              <div>
                <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px] mb-1.5">
                  GST Breakdown Summary
                </p>
                <div className="overflow-x-auto border-y border-slate-300">
                  <table className="w-full text-[10.5px] border-collapse">
                    <thead>
                      <tr className="bg-[#F4F6F9] text-[#1E3A5F] border-b border-slate-300">
                        <th className="py-1.5 px-2 text-left font-bold tracking-wide">RATE</th>
                        <th className="py-1.5 px-2 text-right font-bold tracking-wide">TAXABLE</th>
                        <th className="py-1.5 px-2 text-right font-bold tracking-wide">CGST</th>
                        <th className="py-1.5 px-2 text-right font-bold tracking-wide">SGST</th>
                        <th className="py-1.5 px-2 text-right font-bold tracking-wide">IGST</th>
                        <th className="py-1.5 px-2 text-right font-bold tracking-wide">TOTAL TAX</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                      {totals.taxSlabs.map((slab) => (
                        <tr key={slab.rate}>
                          <td className="py-1.5 px-2 text-slate-700">{slab.rate}%</td>
                          <td className="py-1.5 px-2 text-right text-slate-700">
                            {formatCurrency(slab.taxable, currency)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-700">
                            {slab.cgst > 0 ? formatCurrency(slab.cgst, currency) : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-700">
                            {slab.sgst > 0 ? formatCurrency(slab.sgst, currency) : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-700">
                            {slab.igst > 0 ? formatCurrency(slab.igst, currency) : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-semibold text-slate-900">
                            {formatCurrency(slab.totalTax, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="bg-[#F4F6F9] border border-slate-200 px-3 py-2.5">
              <p className="font-bold text-slate-500 uppercase tracking-wider text-[9px]">
                Amount in Words
              </p>
              <p className="text-[11px] font-bold text-slate-900 mt-1 leading-snug">
                {amountInWords(totals.grandTotal, currency)}
              </p>
            </div>
          </div>

          <div className="md:col-span-5">
            <dl className="space-y-1.5 text-[11.5px]">
              <div className="flex justify-between">
                <dt className="text-slate-700">Subtotal</dt>
                <dd className="tabular-nums text-slate-800">{formatCurrency(totals.subtotal, currency)}</dd>
              </div>
              {totals.totalDiscount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Total Discount</dt>
                  <dd className="tabular-nums">- {formatCurrency(totals.totalDiscount, currency)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
                <dt>Taxable Amount</dt>
                <dd className="tabular-nums">{formatCurrency(totals.taxableAmount, currency)}</dd>
              </div>
              {taxType === 'inter' ? (
                <div className="flex justify-between">
                  <dt className="text-slate-700">IGST</dt>
                  <dd className="tabular-nums text-slate-800">{formatCurrency(totals.igst, currency)}</dd>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <dt className="text-slate-700">CGST</dt>
                    <dd className="tabular-nums text-slate-800">{formatCurrency(totals.cgst, currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-700">SGST</dt>
                    <dd className="tabular-nums text-slate-800">{formatCurrency(totals.sgst, currency)}</dd>
                  </div>
                </>
              )}
              {Math.abs(totals.roundOff) >= 0.005 && (
                <div className="flex justify-between">
                  <dt className="text-slate-600">Round Off</dt>
                  <dd className="tabular-nums text-slate-700">
                    {totals.roundOff >= 0 ? '+' : '-'} {formatCurrency(Math.abs(totals.roundOff), currency)}
                  </dd>
                </div>
              )}
              <div
                className="flex justify-between items-center text-white px-3.5 py-2.5 mt-2"
                style={{ backgroundColor: primary }}
              >
                <dt className="text-[11px] font-bold tracking-wider uppercase text-slate-200">
                  Grand Total
                </dt>
                <dd className="text-sm font-bold tabular-nums">
                  {formatCurrency(totals.grandTotal, currency)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Terms & Bank Details */}
        {(hasTerms || hasBank) && (
          <div className="pt-4 border-t border-slate-300 grid md:grid-cols-12 gap-6 text-[11px]">
            <div className={`${hasBank ? 'md:col-span-7' : 'md:col-span-12'} space-y-3`}>
              {paymentTerms && (
                <div>
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px]">
                    Payment Terms
                  </p>
                  <p className="text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">
                    {paymentTerms}
                  </p>
                </div>
              )}
              {deliveryTerms && (
                <div>
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px]">
                    Delivery Terms
                  </p>
                  <p className="text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">
                    {deliveryTerms}
                  </p>
                </div>
              )}
              {warrantyInfo && (
                <div>
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px]">
                    Warranty
                  </p>
                  <p className="text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">
                    {warrantyInfo}
                  </p>
                </div>
              )}
              {termsAndConditions && (
                <div>
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px]">
                    Terms and Conditions
                  </p>
                  <p className="text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">
                    {termsAndConditions}
                  </p>
                </div>
              )}
              {combinedNotes && (
                <div>
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px]">
                    Additional Notes
                  </p>
                  <p className="text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">
                    {combinedNotes}
                  </p>
                </div>
              )}
            </div>

            {hasBank && (
              <div className="md:col-span-5">
                <div className="bg-[#F4F6F9] border border-slate-200 p-3.5 space-y-1">
                  <p className="font-bold text-[#1E3A5F] uppercase tracking-wider text-[9.5px] mb-1.5">
                    Bank Details
                  </p>
                  {company.bankName && (
                    <p className="text-slate-800">
                      <span className="text-slate-500 inline-block w-16">Bank:</span> {company.bankName}
                    </p>
                  )}
                  {company.accountName && (
                    <p className="text-slate-800">
                      <span className="text-slate-500 inline-block w-16">A/C Name:</span>{' '}
                      {company.accountName}
                    </p>
                  )}
                  {company.accountNumber && (
                    <p className="text-slate-900 font-semibold">
                      <span className="text-slate-500 font-normal inline-block w-16">A/C No.:</span>{' '}
                      {company.accountNumber}
                    </p>
                  )}
                  {company.ifscCode && (
                    <p className="text-slate-900 font-semibold">
                      <span className="text-slate-500 font-normal inline-block w-16">IFSC:</span>{' '}
                      {company.ifscCode}
                    </p>
                  )}
                  {company.branch && (
                    <p className="text-slate-800">
                      <span className="text-slate-500 inline-block w-16">Branch:</span> {company.branch}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Authorized Signatory */}
        <div className="pt-6 flex justify-end">
          <div className="w-52 text-center">
            <p className="text-[11px] text-slate-700">For {companyName}</p>
            <div className="h-12 border-b border-slate-500" />
            <p className="text-[11.5px] font-bold text-slate-900 mt-1.5">Authorized Signatory</p>
          </div>
        </div>

        {/* Document Footer Strip */}
        <div className="pt-2.5 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500">
          <div className="truncate pr-4">
            <span className="font-bold text-[#1E3A5F]">{companyName}</span>
            <span className="mx-2">|</span>
            <span>{qDisplay}</span>
            <span className="mx-2">|</span>
            <span>Computer-generated commercial quotation</span>
          </div>
          <span className="font-semibold shrink-0">Preview</span>
        </div>
      </div>
    </div>
  );
}
