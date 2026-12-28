import { doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db, generateShareToken, handleFirestoreError, OperationType } from './firebase.ts';
import { calculateQuotation, determineTaxType, formatQuoteNumber } from './money.ts';
import type { UserProfile } from '../types/index.ts';

function daysOffsetISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function seedSampleWorkspaceData(admin: UserProfile): Promise<{ seeded: boolean; message: string }> {
  const seedRef = doc(db, 'meta', 'seedState');
  try {
    const existing = await getDoc(seedRef);
    if (existing.exists() && existing.data()?.seeded === true) {
      return { seeded: false, message: 'Sample workspace data has already been loaded.' };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'meta/seedState');
  }

  const companyState = 'Maharashtra';
  const batch = writeBatch(db);

  // Company defaults (only create if not already customized)
  const companyRef = doc(db, 'settings', 'company');
  const existingComp = await getDoc(companyRef);
  if (!existingComp.exists()) {
    batch.set(companyRef, {
      companyName: 'Apex Industrial Systems Pvt. Ltd.',
      logoDataUrl: '',
      address: 'Unit 14, Chakan MIDC Phase II',
      city: 'Pune',
      state: companyState,
      postalCode: '410501',
      email: 'sales@apexindustrial.example',
      phone: '+91 20 4850 2200',
      website: 'https://apexindustrial.example',
      gstin: '27AABCA8942K1Z5',
      bankName: 'HDFC Bank Ltd.',
      accountName: 'Apex Industrial Systems Pvt. Ltd.',
      accountNumber: '50200041982311',
      ifscCode: 'HDFC0000412',
      branch: 'Chakan Industrial Branch, Pune',
      currency: 'INR',
      gstMode: 'exclusive',
      defaultPaymentTerms: '50% advance along with purchase order, 50% balance prior to dispatch.',
      defaultDeliveryTerms: 'Ex-Works Pune within 2–3 weeks from receipt of confirmed PO and advance.',
      defaultWarrantyTerms: '12 months standard manufacturing warranty against defects.',
      defaultTerms:
        '1. Prices are quoted in INR and exclusive of GST unless specified.\n2. Freight and transit insurance will be charged at actuals.\n3. Order once placed cannot be cancelled without prior written consent.\n4. Subject to Pune jurisdiction.',
      defaultValidityDays: 30,
      quotePrefix: 'QT',
      quoteNextNumber: 7,
      accentColor: '#1E40AF',
      updatedAt: serverTimestamp(),
      updatedBy: admin.uid,
    });
  }

  // 5 realistic sample customers (capped <= 10 docs)
  const customers = [
    {
      id: 'cust_demo_01',
      name: 'Rajesh Kulkarni',
      companyName: 'Sahyadri Precision Engineering',
      email: 'procurement@sahyadrieng.example',
      phone: '+91 98220 41200',
      altPhone: '+91 20 2712 4400',
      billingAddress: 'Plot B-12, Bhosari Industrial Estate',
      shippingAddress: 'Plot B-12, Bhosari Industrial Estate',
      gstin: '27AAECS4419M1Z8',
      state: 'Maharashtra',
      city: 'Pune',
      postalCode: '411026',
      customerType: 'enterprise',
      notes: 'Preferred OEM account. Sample demo record.',
    },
    {
      id: 'cust_demo_02',
      name: 'Meera Nair',
      companyName: 'Southern Pack Automation LLP',
      email: 'meera.nair@southernpack.example',
      phone: '+91 98450 88210',
      altPhone: '',
      billingAddress: '44 Peenya Industrial Area, Stage III',
      shippingAddress: '44 Peenya Industrial Area, Stage III',
      gstin: '29ABDFS9012L1Z2',
      state: 'Karnataka',
      city: 'Bengaluru',
      postalCode: '560058',
      customerType: 'business',
      notes: 'Inter-state customer (IGST). Sample demo record.',
    },
    {
      id: 'cust_demo_03',
      name: 'Vikram Desai',
      companyName: 'Navrang Textiles & Mills',
      email: 'v.desai@navrangmills.example',
      phone: '+91 98980 51920',
      altPhone: '',
      billingAddress: '108 GIDC Vatva, Phase IV',
      shippingAddress: '108 GIDC Vatva, Phase IV',
      gstin: '24AAACN7731P1Z1',
      state: 'Gujarat',
      city: 'Ahmedabad',
      postalCode: '382445',
      customerType: 'enterprise',
      notes: 'Interested in AMC bundle. Sample demo record.',
    },
    {
      id: 'cust_demo_04',
      name: 'Ananya Sharma',
      companyName: 'MetroTech Controls India',
      email: 'accounts@metrotech.example',
      phone: '+91 98111 73490',
      altPhone: '',
      billingAddress: 'D-92 Okhla Industrial Area, Phase I',
      shippingAddress: 'D-92 Okhla Industrial Area, Phase I',
      gstin: '07AAECM3192D1Z4',
      state: 'Delhi',
      city: 'New Delhi',
      postalCode: '110020',
      customerType: 'distributor',
      notes: 'Quarterly bulk orders. Sample demo record.',
    },
    {
      id: 'cust_demo_05',
      name: 'Sanjay Joshi',
      companyName: 'Kaveri Agro Processing Co.',
      email: 'sanjay@kaveriagro.example',
      phone: '+91 94230 11904',
      altPhone: '',
      billingAddress: 'Gat 214, Ambad MIDC',
      shippingAddress: 'Gat 214, Ambad MIDC',
      gstin: '27AADCK5541B1Z9',
      state: 'Maharashtra',
      city: 'Nashik',
      postalCode: '422010',
      customerType: 'business',
      notes: 'Evaluating conveyor upgrade. Sample demo record.',
    },
  ];

  for (const c of customers) {
    batch.set(doc(db, 'customers', c.id), {
      ...c,
      assignedToUid: admin.uid,
      assignedToName: admin.displayName,
      createdByUid: admin.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 6 centralized master catalogue products
  const products = [
    {
      id: 'prod_demo_01',
      name: 'AC Variable Frequency Drive 5.5kW',
      sku: 'DRV-VFD-550',
      hsnCode: '8504',
      description: 'Heavy-duty 3-phase vector control VFD with Modbus RTU',
      category: 'Drives & Motion',
      unit: 'Pieces',
      unitPrice: 34500,
      gstRate: 18,
      status: 'active',
    },
    {
      id: 'prod_demo_02',
      name: 'Programmable Logic Controller (32 I/O)',
      sku: 'PLC-32IO-PRO',
      hsnCode: '8537',
      description: 'Compact Ethernet PLC module with 16 DI / 16 DO',
      category: 'Automation Panels',
      unit: 'Pieces',
      unitPrice: 26800,
      gstRate: 18,
      status: 'active',
    },
    {
      id: 'prod_demo_03',
      name: '10-inch Industrial HMI Touch Panel',
      sku: 'HMI-10-TFT',
      hsnCode: '8537',
      description: 'IP65 rated TFT display with dual serial & LAN ports',
      category: 'Automation Panels',
      unit: 'Pieces',
      unitPrice: 21500,
      gstRate: 18,
      status: 'active',
    },
    {
      id: 'prod_demo_04',
      name: 'Control Panel Enclosure (SS-304)',
      sku: 'ENC-SS-8060',
      hsnCode: '8538',
      description: 'Stainless steel floor-standing IP55 cabinet 800x600x250mm',
      category: 'Enclosures',
      unit: 'Sets',
      unitPrice: 18200,
      gstRate: 18,
      status: 'active',
    },
    {
      id: 'prod_demo_05',
      name: 'Armoured Control Cable (4 Core x 2.5sqmm)',
      sku: 'CBL-ARM-4C25',
      hsnCode: '8544',
      description: 'Copper conductor FRLS armoured industrial cable',
      category: 'Cabling & Accessories',
      unit: 'Meters',
      unitPrice: 185,
      gstRate: 18,
      status: 'active',
    },
    {
      id: 'prod_demo_06',
      name: 'On-Site Commissioning & AMC Package',
      sku: 'SRV-COMM-AMC',
      hsnCode: '998719',
      description: 'Installation supervision, PLC tuning, and 4 preventive visits/year',
      category: 'Services',
      unit: 'Services',
      unitPrice: 28000,
      gstRate: 18,
      status: 'active',
    },
  ];

  for (const p of products) {
    batch.set(doc(db, 'products', p.id), {
      ...p,
      createdByUid: admin.uid,
      updatedByUid: admin.uid,
      updatedByName: admin.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'products', p.id, 'history', 'hist_init'), {
      action: 'created',
      summary: 'Initial master catalogue demo entry',
      changedFields: 'All fields',
      newPrice: p.unitPrice,
      newGst: p.gstRate,
      changedByUid: admin.uid,
      changedByName: admin.displayName,
      createdAt: serverTimestamp(),
    });
  }

  // 5 realistic quotations across statuses
  const year = new Date().getFullYear();
  const quoteSpecs = [
    {
      id: 'qt_demo_01',
      num: 1,
      cust: customers[0],
      status: 'accepted',
      date: daysOffsetISO(-42),
      valid: daysOffsetISO(-12),
      lines: [
        { p: products[0], qty: 4, disc: 5 },
        { p: products[1], qty: 2, disc: 0 },
        { p: products[5], qty: 1, disc: 0 },
      ],
    },
    {
      id: 'qt_demo_02',
      num: 2,
      cust: customers[1],
      status: 'accepted',
      date: daysOffsetISO(-25),
      valid: daysOffsetISO(5),
      lines: [
        { p: products[1], qty: 3, disc: 3 },
        { p: products[2], qty: 3, disc: 0 },
        { p: products[4], qty: 250, disc: 0 },
      ],
    },
    {
      id: 'qt_demo_03',
      num: 3,
      cust: customers[2],
      status: 'sent',
      date: daysOffsetISO(-8),
      valid: daysOffsetISO(22),
      lines: [
        { p: products[0], qty: 6, disc: 7.5 },
        { p: products[3], qty: 2, disc: 0 },
      ],
    },
    {
      id: 'qt_demo_04',
      num: 4,
      cust: customers[3],
      status: 'rejected',
      date: daysOffsetISO(-19),
      valid: daysOffsetISO(11),
      lines: [
        { p: products[2], qty: 5, disc: 2 },
        { p: products[3], qty: 1, disc: 0 },
      ],
    },
    {
      id: 'qt_demo_05',
      num: 5,
      cust: customers[4],
      status: 'draft',
      date: daysOffsetISO(-2),
      valid: daysOffsetISO(28),
      lines: [
        { p: products[0], qty: 2, disc: 0 },
        { p: products[5], qty: 1, disc: 0 },
      ],
    },
  ];

  for (const spec of quoteSpecs) {
    const taxType = determineTaxType(companyState, spec.cust.state);
    const calc = calculateQuotation(
      spec.lines.map((l, i) => ({
        id: `li_${i}`,
        productId: l.p.id,
        isCustom: false,
        name: l.p.name,
        sku: l.p.sku,
        hsnCode: l.p.hsnCode,
        description: l.p.description,
        unit: l.p.unit,
        qty: l.qty,
        unitPrice: l.p.unitPrice,
        discountType: 'percent',
        discountValue: l.disc,
        gstRate: l.p.gstRate,
      })),
      taxType,
      'exclusive',
      'percent',
      0
    );

    const qNumber = formatQuoteNumber('QT', spec.num, year);
    batch.set(doc(db, 'quotations', spec.id), {
      quoteNumber: qNumber,
      revisionNumber: 1,
      status: spec.status,
      quoteDate: spec.date,
      validUntil: spec.valid,
      referenceNumber: `RFQ-${year}-${100 + spec.num}`,
      salespersonUid: admin.uid,
      salespersonName: admin.displayName,
      customerId: spec.cust.id,
      customerSnapshot: {
        name: spec.cust.name,
        companyName: spec.cust.companyName,
        email: spec.cust.email,
        phone: spec.cust.phone,
        billingAddress: spec.cust.billingAddress,
        shippingAddress: spec.cust.shippingAddress,
        gstin: spec.cust.gstin,
        state: spec.cust.state,
        city: spec.cust.city,
        postalCode: spec.cust.postalCode,
      },
      companyState,
      customerState: spec.cust.state,
      taxType,
      gstMode: 'exclusive',
      items: calc.lines,
      globalDiscountType: 'percent',
      globalDiscountValue: 0,
      totals: calc.totals,
      paymentTerms: '50% advance along with purchase order, 50% balance prior to dispatch.',
      deliveryTerms: 'Ex-Works Pune within 2–3 weeks from receipt of confirmed PO.',
      warrantyInfo: '12 months standard manufacturing warranty.',
      notes: 'Sample demo quotation loaded for workspace preview.',
      termsAndConditions: 'Prices exclusive of GST. Subject to Pune jurisdiction.',
      additionalInstructions: '',
      shareToken: generateShareToken(),
      createdByUid: admin.uid,
      createdByName: admin.displayName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3 follow-ups (1 overdue, 2 upcoming)
  const followups = [
    {
      id: 'fu_demo_01',
      title: 'Confirm PO timeline with Navrang Textiles',
      notes: 'Review discount tier for 6x 5.5kW VFD drives.',
      dueDate: daysOffsetISO(-1),
      status: 'pending',
      priority: 'high',
      type: 'call',
      customerId: customers[2].id,
      customerName: customers[2].companyName,
      quotationId: 'qt_demo_03',
      quoteNumber: formatQuoteNumber('QT', 3, year),
    },
    {
      id: 'fu_demo_02',
      title: 'Send technical datasheet for HMI & PLC',
      notes: 'Share wiring diagram with engineering lead.',
      dueDate: daysOffsetISO(2),
      status: 'pending',
      priority: 'medium',
      type: 'email',
      customerId: customers[1].id,
      customerName: customers[1].companyName,
      quotationId: 'qt_demo_02',
      quoteNumber: formatQuoteNumber('QT', 2, year),
    },
    {
      id: 'fu_demo_03',
      title: 'Schedule site visit for Kaveri Agro',
      notes: 'Finalize draft quotation requirements.',
      dueDate: daysOffsetISO(4),
      status: 'pending',
      priority: 'medium',
      type: 'meeting',
      customerId: customers[4].id,
      customerName: customers[4].companyName,
      quotationId: 'qt_demo_05',
      quoteNumber: formatQuoteNumber('QT', 5, year),
    },
  ];

  for (const f of followups) {
    batch.set(doc(db, 'followups', f.id), {
      ...f,
      assignedToUid: admin.uid,
      assignedToName: admin.displayName,
      createdByUid: admin.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'activityLogs', 'act_demo_seed'), {
    entityType: 'settings',
    entityId: 'seedState',
    entityLabel: 'Sample Demo Data',
    action: 'loaded',
    summary: 'Loaded 5 customers, 6 master products, 5 quotations, and 3 follow-ups (demo records).',
    actorUid: admin.uid,
    actorName: admin.displayName,
    createdAt: serverTimestamp(),
  });

  batch.set(seedRef, {
    seeded: true,
    seededByUid: admin.uid,
    seededAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/seedState');
  }

  return { seeded: true, message: 'Sample demo data loaded successfully.' };
}
