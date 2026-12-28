import type { Timestamp } from 'firebase/firestore';
import type {
  ComputedQuotationLine,
  CurrencyCode,
  DiscountType,
  GstMode,
  QuotationTotals,
  TaxType,
} from '../lib/money.ts';

export type UserRole = 'admin' | 'employee';

export type QuotationStatus =
  | 'draft'
  | 'sent'
  | 'viewed'
  | 'accepted'
  | 'rejected'
  | 'expired';

export type CustomerType =
  | 'business'
  | 'individual'
  | 'enterprise'
  | 'government'
  | 'distributor';

export type ProductStatus = 'active' | 'archived';

export type FollowUpStatus = 'pending' | 'completed';
export type FollowUpPriority = 'low' | 'medium' | 'high';
export type FollowUpType = 'call' | 'email' | 'meeting' | 'whatsapp' | 'note';

export type PageRoute =
  | 'dashboard'
  | 'customers'
  | 'products'
  | 'quotations'
  | 'create-quotation'
  | 'quotation-detail'
  | 'followups'
  | 'reports'
  | 'users'
  | 'company-settings'
  | 'profile';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  designation?: string;
  signatureText?: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CompanySettings {
  companyName: string;
  logoDataUrl?: string;
  address?: string;
  city?: string;
  state: string;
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
  currency: CurrencyCode;
  gstMode: GstMode;
  defaultPaymentTerms?: string;
  defaultDeliveryTerms?: string;
  defaultWarrantyTerms?: string;
  defaultTerms?: string;
  defaultValidityDays?: number;
  quotePrefix: string;
  quoteNextNumber: number;
  accentColor?: string;
  updatedAt?: Timestamp | null;
  updatedBy?: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  companyName: string;
  email: string;
  phone: string;
  altPhone?: string;
  billingAddress?: string;
  shippingAddress?: string;
  gstin?: string;
  state: string;
  city?: string;
  postalCode?: string;
  customerType: CustomerType;
  notes?: string;
  assignedToUid: string;
  assignedToName?: string;
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ProductRecord {
  id: string;
  name: string;
  sku: string;
  hsnCode?: string;
  description?: string;
  category: string;
  unit: string;
  unitPrice: number;
  gstRate: number;
  status: ProductStatus;
  createdByUid: string;
  updatedByUid: string;
  updatedByName?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ProductHistoryEntry {
  id: string;
  action: 'created' | 'updated' | 'archived' | 'restored' | 'imported';
  summary: string;
  changedFields?: string;
  previousPrice?: number;
  newPrice?: number;
  previousGst?: number;
  newGst?: number;
  changedByUid: string;
  changedByName: string;
  createdAt?: Timestamp | null;
}

export interface CustomerSnapshot {
  name: string;
  companyName: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  gstin: string;
  state: string;
  city: string;
  postalCode: string;
}

export interface QuotationRecord {
  id: string;
  quoteNumber: string;
  revisionNumber: number;
  status: QuotationStatus;
  quoteDate: string;
  validUntil: string;
  referenceNumber?: string;
  salespersonUid: string;
  salespersonName?: string;
  customerId: string;
  customerSnapshot: CustomerSnapshot;
  companyState?: string;
  customerState?: string;
  taxType: TaxType;
  gstMode: GstMode;
  items: ComputedQuotationLine[];
  globalDiscountType?: DiscountType;
  globalDiscountValue?: number;
  totals: QuotationTotals;
  paymentTerms?: string;
  deliveryTerms?: string;
  warrantyInfo?: string;
  notes?: string;
  termsAndConditions?: string;
  additionalInstructions?: string;
  shareToken?: string;
  customerResponseNote?: string;
  createdByUid: string;
  createdByName?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface QuotationRevisionRecord {
  id: string;
  revisionNumber: number;
  changeSummary: string;
  savedByUid: string;
  savedByName: string;
  savedAt?: Timestamp | null;
  grandTotal: number;
  snapshot: {
    quoteNumber: string;
    revisionNumber: number;
    quoteDate: string;
    validUntil: string;
    taxType: TaxType;
    gstMode: GstMode;
    items: ComputedQuotationLine[];
    globalDiscountType?: DiscountType;
    globalDiscountValue?: number;
    totals: QuotationTotals;
    paymentTerms?: string;
    deliveryTerms?: string;
    warrantyInfo?: string;
    notes?: string;
    termsAndConditions?: string;
  };
}

export interface PublicQuoteRecord {
  quotationId: string;
  ownerUid: string;
  quoteNumber: string;
  revisionNumber?: number;
  status: 'pending' | 'accepted' | 'rejected';
  companySnapshot: Partial<CompanySettings>;
  quoteSnapshot: {
    quoteNumber: string;
    revisionNumber: number;
    quoteDate: string;
    validUntil: string;
    referenceNumber?: string;
    salespersonName?: string;
    customerSnapshot: CustomerSnapshot;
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
  };
  customerNote?: string;
  respondedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface FollowUpRecord {
  id: string;
  title: string;
  notes?: string;
  dueDate: string;
  status: FollowUpStatus;
  priority: FollowUpPriority;
  type: FollowUpType;
  customerId: string;
  customerName?: string;
  quotationId?: string;
  quoteNumber?: string;
  assignedToUid: string;
  assignedToName?: string;
  createdByUid: string;
  completedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface EmailLogRecord {
  id: string;
  quotationId: string;
  quoteNumber: string;
  recipientEmail: string;
  subject: string;
  bodyPreview?: string;
  status: 'sent' | 'failed' | 'unconfigured';
  errorMessage?: string;
  sentByUid: string;
  sentByName?: string;
  createdAt?: Timestamp | null;
}

export interface ActivityLogRecord {
  id: string;
  entityType: 'customer' | 'product' | 'quotation' | 'followup' | 'user' | 'settings';
  entityId: string;
  entityLabel: string;
  action: string;
  summary: string;
  actorUid: string;
  actorName?: string;
  createdAt?: Timestamp | null;
}

export interface ParsedCatalogRow {
  rowNumber: number;
  name: string;
  sku: string;
  hsnCode: string;
  description: string;
  category: string;
  unit: string;
  unitPrice: number;
  gstRate: number;
  status: ProductStatus;
  errors: string[];
}
