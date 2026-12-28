export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Chandigarh',
  'Jammu & Kashmir',
  'Ladakh',
] as const;

export const PRODUCT_UNITS = [
  'Pieces',
  'Kilograms',
  'Meters',
  'Sets',
  'Hours',
  'Services',
  'Boxes',
  'Licenses',
] as const;

export const GST_RATES = [0, 5, 12, 18, 28] as const;

export type DiscountType = 'percent' | 'fixed';
export type GstMode = 'exclusive' | 'inclusive';
export type TaxType = 'intra' | 'inter';
export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export interface QuotationLineInput {
  id: string;
  productId?: string;
  isCustom: boolean;
  name: string;
  sku: string;
  hsnCode?: string;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  discountType: DiscountType;
  discountValue: number;
  gstRate: number;
}

export interface ComputedQuotationLine extends QuotationLineInput {
  lineSubtotal: number;
  lineDiscount: number;
  lineTaxable: number;
  lineTaxAmount: number;
  lineCgst: number;
  lineSgst: number;
  lineIgst: number;
  lineTotal: number;
}

export interface TaxSlabBreakdown {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface QuotationTotals {
  subtotal: number;
  itemDiscounts: number;
  globalDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  grossBeforeRound: number;
  roundOff: number;
  grandTotal: number;
  taxSlabs: TaxSlabBreakdown[];
}

/**
 * Convert a rupee/currency amount into integer minor units (paise/cents)
 * to eliminate IEEE-754 floating-point drift during financial calculations.
 */
export function toPaise(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function determineTaxType(companyState: string, customerState: string): TaxType {
  const c1 = (companyState || '').trim().toLowerCase();
  const c2 = (customerState || '').trim().toLowerCase();
  if (!c1 || !c2) return 'intra';
  return c1 === c2 ? 'intra' : 'inter';
}

/**
 * Exact integer-paise GST calculation supporting:
 * - Exclusive & Inclusive GST pricing
 * - Intra-state (CGST + SGST split evenly) vs Inter-state (IGST)
 * - Item-level percentage or fixed discounts
 * - Optional global quotation-level discount distributed proportionally before tax
 */
export function calculateQuotation(
  items: QuotationLineInput[],
  taxType: TaxType,
  gstMode: GstMode,
  globalDiscountType: DiscountType = 'percent',
  globalDiscountValue = 0
): { lines: ComputedQuotationLine[]; totals: QuotationTotals } {
  // First pass: calculate line base and item discount in paise
  const prelim = items.map((item) => {
    const qty = Math.max(0, Number(item.qty) || 0);
    const unitPricePaise = Math.max(0, toPaise(Number(item.unitPrice) || 0));
    const gstRate = Math.max(0, Math.min(100, Number(item.gstRate) || 0));
    const lineRawPaise = Math.round(qty * unitPricePaise);

    let lineDiscountPaise = 0;
    const discVal = Math.max(0, Number(item.discountValue) || 0);
    if (item.discountType === 'percent') {
      lineDiscountPaise = Math.round((lineRawPaise * Math.min(100, discVal)) / 100);
    } else {
      lineDiscountPaise = Math.min(lineRawPaise, toPaise(discVal));
    }

    const afterItemDiscPaise = Math.max(0, lineRawPaise - lineDiscountPaise);
    return { item, gstRate, lineRawPaise, lineDiscountPaise, afterItemDiscPaise };
  });

  const sumAfterItemDiscPaise = prelim.reduce((acc, p) => acc + p.afterItemDiscPaise, 0);
  const gVal = Math.max(0, Number(globalDiscountValue) || 0);
  let globalDiscountPaise = 0;
  if (globalDiscountType === 'percent') {
    globalDiscountPaise = Math.round((sumAfterItemDiscPaise * Math.min(100, gVal)) / 100);
  } else {
    globalDiscountPaise = Math.min(sumAfterItemDiscPaise, toPaise(gVal));
  }

  // Distribute global discount proportionally across lines so tax slabs stay exact
  let allocatedGlobalPaise = 0;
  const slabMap = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number }>();

  const lines: ComputedQuotationLine[] = prelim.map((p, idx) => {
    let shareOfGlobal = 0;
    if (globalDiscountPaise > 0 && sumAfterItemDiscPaise > 0) {
      if (idx === prelim.length - 1) {
        shareOfGlobal = globalDiscountPaise - allocatedGlobalPaise;
      } else {
        shareOfGlobal = Math.round((globalDiscountPaise * p.afterItemDiscPaise) / sumAfterItemDiscPaise);
        allocatedGlobalPaise += shareOfGlobal;
      }
    }

    const netLinePaise = Math.max(0, p.afterItemDiscPaise - shareOfGlobal);
    let taxablePaise = netLinePaise;
    let totalTaxPaise = 0;
    let grossLinePaise = netLinePaise;

    if (gstMode === 'inclusive') {
      // netLinePaise already includes GST: taxable = net / (1 + rate/100)
      taxablePaise = Math.round((netLinePaise * 100) / (100 + p.gstRate));
      totalTaxPaise = netLinePaise - taxablePaise;
      grossLinePaise = netLinePaise;
    } else {
      taxablePaise = netLinePaise;
      totalTaxPaise = Math.round((taxablePaise * p.gstRate) / 100);
      grossLinePaise = taxablePaise + totalTaxPaise;
    }

    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    if (taxType === 'intra') {
      cgstPaise = Math.floor(totalTaxPaise / 2);
      sgstPaise = totalTaxPaise - cgstPaise;
    } else {
      igstPaise = totalTaxPaise;
    }

    const existingSlab = slabMap.get(p.gstRate) || { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    existingSlab.taxable += taxablePaise;
    existingSlab.cgst += cgstPaise;
    existingSlab.sgst += sgstPaise;
    existingSlab.igst += igstPaise;
    slabMap.set(p.gstRate, existingSlab);

    return {
      ...p.item,
      lineSubtotal: fromPaise(p.lineRawPaise),
      lineDiscount: fromPaise(p.lineDiscountPaise),
      lineTaxable: fromPaise(taxablePaise),
      lineTaxAmount: fromPaise(totalTaxPaise),
      lineCgst: fromPaise(cgstPaise),
      lineSgst: fromPaise(sgstPaise),
      lineIgst: fromPaise(igstPaise),
      lineTotal: fromPaise(grossLinePaise),
    };
  });

  const subtotalPaise = prelim.reduce((acc, p) => acc + p.lineRawPaise, 0);
  const itemDiscountsPaise = prelim.reduce((acc, p) => acc + p.lineDiscountPaise, 0);
  const taxableAmountPaise = Array.from(slabMap.values()).reduce((acc, s) => acc + s.taxable, 0);
  const cgstPaise = Array.from(slabMap.values()).reduce((acc, s) => acc + s.cgst, 0);
  const sgstPaise = Array.from(slabMap.values()).reduce((acc, s) => acc + s.sgst, 0);
  const igstPaise = Array.from(slabMap.values()).reduce((acc, s) => acc + s.igst, 0);
  const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
  const grossBeforeRoundPaise = taxableAmountPaise + totalTaxPaise;
  const roundedGrandTotalPaise = Math.round(grossBeforeRoundPaise / 100) * 100;
  const roundOffPaise = roundedGrandTotalPaise - grossBeforeRoundPaise;

  const taxSlabs: TaxSlabBreakdown[] = Array.from(slabMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, s]) => ({
      rate,
      taxable: fromPaise(s.taxable),
      cgst: fromPaise(s.cgst),
      sgst: fromPaise(s.sgst),
      igst: fromPaise(s.igst),
      totalTax: fromPaise(s.cgst + s.sgst + s.igst),
    }));

  return {
    lines,
    totals: {
      subtotal: fromPaise(subtotalPaise),
      itemDiscounts: fromPaise(itemDiscountsPaise),
      globalDiscount: fromPaise(globalDiscountPaise),
      totalDiscount: fromPaise(itemDiscountsPaise + globalDiscountPaise),
      taxableAmount: fromPaise(taxableAmountPaise),
      cgst: fromPaise(cgstPaise),
      sgst: fromPaise(sgstPaise),
      igst: fromPaise(igstPaise),
      totalTax: fromPaise(totalTaxPaise),
      grossBeforeRound: fromPaise(grossBeforeRoundPaise),
      roundOff: fromPaise(roundOffPaise),
      grandTotal: fromPaise(roundedGrandTotalPaise),
      taxSlabs,
    },
  };
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  if (currency === 'INR') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

/** Format currency for PDFKit standard Helvetica fonts (avoids missing ₹ glyph in Latin-1 font) */
export function formatCurrencyAscii(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  const symbolMap: Record<CurrencyCode, string> = {
    INR: 'INR ',
    USD: '$',
    EUR: 'EUR ',
    GBP: 'GBP ',
  };
  return `${symbolMap[currency] || 'INR '}${formatted}`;
}

/** Format currency for PDFKit when Unicode TrueType font (NotoSans) with ₹ glyph is embedded */
export function formatCurrencyPdf(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  const symbolMap: Record<CurrencyCode, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
  };
  return `${symbolMap[currency] || '₹'}${formatted}`;
}

export function formatCompactCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  if (currency === 'INR') {
    if (Math.abs(num) >= 10000000) return `₹${(num / 10000000).toFixed(2)}Cr`;
    if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(2)}L`;
    if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(1)}k`;
    return `₹${num.toFixed(0)}`;
  }
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '£';
  if (Math.abs(num) >= 1000000) return `${sym}${(num / 1000000).toFixed(2)}M`;
  if (Math.abs(num) >= 1000) return `${sym}${(num / 1000).toFixed(1)}k`;
  return `${sym}${num.toFixed(0)}`;
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h === 0) return twoDigitsToWords(r);
  if (r === 0) return `${ONES[h]} Hundred`;
  return `${ONES[h]} Hundred ${twoDigitsToWords(r)}`;
}

/**
 * Convert numeric amount into Indian numbering system words (Crore / Lakh / Thousand / Hundred).
 */
export function amountInWords(amount: number, currency: CurrencyCode = 'INR'): string {
  const totalPaise = Math.max(0, toPaise(Math.abs(amount)));
  let rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  const currencyLabel: Record<CurrencyCode, [string, string]> = {
    INR: ['Rupees', 'Paise'],
    USD: ['Dollars', 'Cents'],
    EUR: ['Euros', 'Cents'],
    GBP: ['Pounds', 'Pence'],
  };
  const [major, minor] = currencyLabel[currency] || ['Rupees', 'Paise'];

  if (rupees === 0 && paise === 0) {
    return `${currency === 'INR' ? 'Indian ' : ''}${major} Zero Only`;
  }

  const parts: string[] = [];
  if (currency === 'INR') {
    const crore = Math.floor(rupees / 10000000);
    rupees %= 10000000;
    const lakh = Math.floor(rupees / 100000);
    rupees %= 100000;
    const thousand = Math.floor(rupees / 1000);
    rupees %= 1000;
    const rest = rupees;

    if (crore > 0) parts.push(`${threeDigitsToWords(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    if (rest > 0) parts.push(threeDigitsToWords(rest));
  } else {
    const million = Math.floor(rupees / 1000000);
    rupees %= 1000000;
    const thousand = Math.floor(rupees / 1000);
    rupees %= 1000;
    if (million > 0) parts.push(`${threeDigitsToWords(million)} Million`);
    if (thousand > 0) parts.push(`${threeDigitsToWords(thousand)} Thousand`);
    if (rupees > 0) parts.push(threeDigitsToWords(rupees));
  }

  const majorWords = `${currency === 'INR' ? 'Indian ' : ''}${major} ${parts.join(' ')}`;
  if (paise > 0) {
    return `${majorWords} and ${twoDigitsToWords(paise)} ${minor} Only`;
  }
  return `${majorWords} Only`;
}

export function formatQuoteNumber(prefix: string, nextNum: number, year?: number): string {
  const cleanPrefix = (prefix || 'QT').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const y = year ?? new Date().getFullYear();
  const padded = String(Math.max(1, Math.floor(nextNum))).padStart(4, '0');
  return `${cleanPrefix}-${y}-${padded}`;
}
