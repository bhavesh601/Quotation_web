import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Archive,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { db, handleFirestoreError, logActivity, OperationType, parseFriendlyError } from '../lib/firebase.ts';
import {
  downloadProductImportTemplate,
  exportRowsToCsv,
  exportRowsToExcel,
} from '../lib/export.ts';
import { formatCurrency, GST_RATES, PRODUCT_UNITS } from '../lib/money.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  btnPrimaryCls,
  btnSecondaryCls,
  EmptyState,
  inputCls,
  labelCls,
  Modal,
  SkeletonRows,
  useToast,
} from '../components/ui/Primitives.tsx';
import type {
  ParsedCatalogRow,
  ProductHistoryEntry,
  ProductRecord,
  ProductStatus,
} from '../types/index.ts';

const EMPTY_PRODUCT = {
  name: '',
  sku: '',
  hsnCode: '',
  description: '',
  category: 'General',
  unit: 'Pieces',
  unitPrice: '',
  gstRate: '18',
  status: 'active' as ProductStatus,
};

export function ProductsPage() {
  const { profile, company, isAdmin } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('active');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRecord | null>(null);
  const [form, setForm] = useState(EMPTY_PRODUCT);
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyProduct, setHistoryProduct] = useState<ProductRecord | null>(null);
  const [historyEntries, setHistoryEntries] = useState<ProductHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [parsedRows, setParsedRows] = useState<ParsedCatalogRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadProducts = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'products'), limit(300)));
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductRecord, 'id'>) }));
      list.sort((a, b) => a.name.localeCompare(b.name));
      setProducts(list);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'products');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_PRODUCT);
    setFormOpen(true);
  };

  const openEdit = (p: ProductRecord) => {
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      hsnCode: p.hsnCode || '',
      description: p.description || '',
      category: p.category,
      unit: p.unit,
      unitPrice: String(p.unitPrice),
      gstRate: String(p.gstRate),
      status: p.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    const price = Number(form.unitPrice);
    const gst = Number(form.gstRate);
    if (!form.name.trim() || !form.sku.trim()) {
      toast('Product name and SKU are required.', 'error');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast('Enter a valid non-negative unit price.', 'error');
      return;
    }
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
      toast('GST rate must be between 0% and 100%.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const changes: string[] = [];
        if (editing.unitPrice !== price) changes.push(`Price: ${editing.unitPrice} → ${price}`);
        if (editing.gstRate !== gst) changes.push(`GST: ${editing.gstRate}% → ${gst}%`);
        if (editing.name !== form.name.trim()) changes.push(`Name updated`);
        if (editing.sku !== form.sku.trim()) changes.push(`SKU: ${editing.sku} → ${form.sku.trim()}`);
        if (editing.unit !== form.unit) changes.push(`Unit: ${editing.unit} → ${form.unit}`);
        if (editing.status !== form.status) changes.push(`Status: ${editing.status} → ${form.status}`);

        await updateDoc(doc(db, 'products', editing.id), {
          name: form.name.trim().slice(0, 160),
          sku: form.sku.trim().toUpperCase().slice(0, 64),
          hsnCode: form.hsnCode.trim().slice(0, 20),
          description: form.description.trim().slice(0, 800),
          category: form.category.trim().slice(0, 80) || 'General',
          unit: form.unit,
          unitPrice: Math.round(price * 100) / 100,
          gstRate: gst,
          status: form.status,
          updatedByUid: profile.uid,
          updatedByName: profile.displayName,
          updatedAt: serverTimestamp(),
        });

        await addDoc(collection(db, 'products', editing.id, 'history'), {
          action: editing.status !== form.status ? (form.status === 'archived' ? 'archived' : 'restored') : 'updated',
          summary: changes.length ? changes.join('; ') : 'Updated product metadata',
          changedFields: changes.join(', ').slice(0, 600),
          previousPrice: editing.unitPrice,
          newPrice: Math.round(price * 100) / 100,
          previousGst: editing.gstRate,
          newGst: gst,
          changedByUid: profile.uid,
          changedByName: profile.displayName,
          createdAt: serverTimestamp(),
        });

        await logActivity({
          entityType: 'product',
          entityId: editing.id,
          entityLabel: form.sku.trim().toUpperCase(),
          action: 'updated',
          summary: `Updated master product ${form.name.trim()} (${changes.join('; ') || 'details'})`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });

        toast('Master product updated. Existing quotations retain their original price snapshots.');
      } else {
        const ref = await addDoc(collection(db, 'products'), {
          name: form.name.trim().slice(0, 160),
          sku: form.sku.trim().toUpperCase().slice(0, 64),
          hsnCode: form.hsnCode.trim().slice(0, 20),
          description: form.description.trim().slice(0, 800),
          category: form.category.trim().slice(0, 80) || 'General',
          unit: form.unit,
          unitPrice: Math.round(price * 100) / 100,
          gstRate: gst,
          status: form.status,
          createdByUid: profile.uid,
          updatedByUid: profile.uid,
          updatedByName: profile.displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await addDoc(collection(db, 'products', ref.id, 'history'), {
          action: 'created',
          summary: `Added to master catalogue at ${formatCurrency(price, company.currency)} (${gst}% GST)`,
          changedFields: 'Initial entry',
          newPrice: Math.round(price * 100) / 100,
          newGst: gst,
          changedByUid: profile.uid,
          changedByName: profile.displayName,
          createdAt: serverTimestamp(),
        });

        await logActivity({
          entityType: 'product',
          entityId: ref.id,
          entityLabel: form.sku.trim().toUpperCase(),
          action: 'created',
          summary: `Added master product ${form.name.trim()}`,
          actorUid: profile.uid,
          actorName: profile.displayName,
        });

        toast('Product added to centralized catalogue.');
      }

      setFormOpen(false);
      await loadProducts();
    } catch (err) {
      try {
        handleFirestoreError(err, editing ? OperationType.UPDATE : OperationType.CREATE, 'products');
      } catch (wrapped) {
        toast(parseFriendlyError(wrapped), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (p: ProductRecord) => {
    if (!profile || !isAdmin) return;
    const nextStatus: ProductStatus = p.status === 'active' ? 'archived' : 'active';
    try {
      await updateDoc(doc(db, 'products', p.id), {
        status: nextStatus,
        updatedByUid: profile.uid,
        updatedByName: profile.displayName,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'products', p.id, 'history'), {
        action: nextStatus === 'archived' ? 'archived' : 'restored',
        summary: nextStatus === 'archived' ? 'Product archived from active selection' : 'Product restored to active catalogue',
        changedFields: 'status',
        previousPrice: p.unitPrice,
        newPrice: p.unitPrice,
        previousGst: p.gstRate,
        newGst: p.gstRate,
        changedByUid: profile.uid,
        changedByName: profile.displayName,
        createdAt: serverTimestamp(),
      });
      toast(nextStatus === 'archived' ? 'Product archived.' : 'Product restored.');
      setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: nextStatus } : x)));
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    }
  };

  const openHistory = async (p: ProductRecord) => {
    setHistoryProduct(p);
    setLoadingHistory(true);
    setHistoryEntries([]);
    try {
      const snap = await getDocs(
        query(collection(db, 'products', p.id, 'history'), orderBy('createdAt', 'desc'), limit(50))
      );
      setHistoryEntries(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductHistoryEntry, 'id'>) }))
      );
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setParsing(true);
    setParsedRows([]);
    setImportOpen(true);

    try {
      const reader = new FileReader();
      const base64Data = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/catalog/parse-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, base64Data }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not parse uploaded spreadsheet.');
      setParsedRows(json.rows || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed.', 'error');
      setImportOpen(false);
    } finally {
      setParsing(false);
    }
  };

  const commitImport = async () => {
    if (!profile || !isAdmin) return;
    const valid = parsedRows.filter((r) => r.errors.length === 0);
    if (valid.length === 0) {
      toast('No valid rows to import.', 'error');
      return;
    }

    setImporting(true);
    try {
      // Firestore batch limit is 500 ops; each row writes 1 product + 1 history doc (200 rows per batch)
      for (let i = 0; i < valid.length; i += 150) {
        const chunk = valid.slice(i, i + 150);
        const batch = writeBatch(db);
        for (const r of chunk) {
          const pRef = doc(collection(db, 'products'));
          batch.set(pRef, {
            name: r.name.slice(0, 160),
            sku: r.sku.toUpperCase().slice(0, 64),
            hsnCode: (r.hsnCode || '').slice(0, 20),
            description: (r.description || '').slice(0, 800),
            category: (r.category || 'General').slice(0, 80),
            unit: r.unit,
            unitPrice: r.unitPrice,
            gstRate: r.gstRate,
            status: r.status,
            createdByUid: profile.uid,
            updatedByUid: profile.uid,
            updatedByName: profile.displayName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(collection(db, 'products', pRef.id, 'history')), {
            action: 'imported',
            summary: `Bulk imported at ${formatCurrency(r.unitPrice, company.currency)} (${r.gstRate}% GST)`,
            changedFields: 'Bulk spreadsheet import',
            newPrice: r.unitPrice,
            newGst: r.gstRate,
            changedByUid: profile.uid,
            changedByName: profile.displayName,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await logActivity({
        entityType: 'product',
        entityId: 'bulk_import',
        entityLabel: `${valid.length} products`,
        action: 'imported',
        summary: `Bulk imported ${valid.length} products into centralized master catalogue`,
        actorUid: profile.uid,
        actorName: profile.displayName,
      });
      toast(`Imported ${valid.length} master products.`);
      setImportOpen(false);
      setParsedRows([]);
      await loadProducts();
    } catch (err) {
      toast(parseFriendlyError(err), 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExport = (fmt: 'csv' | 'xlsx') => {
    const rows = filtered.map((p) => ({
      Name: p.name,
      SKU: p.sku,
      'HSN Code': p.hsnCode || '',
      Description: p.description || '',
      Category: p.category,
      Unit: p.unit,
      'Unit Price': p.unitPrice,
      'GST Rate': p.gstRate,
      Status: p.status,
    }));
    if (fmt === 'csv') exportRowsToCsv(rows, 'QuoteLedger_Products.csv');
    else exportRowsToExcel(rows, 'QuoteLedger_Products.xlsx', 'Products');
  };

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.hsnCode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, statusFilter]);

  const validImportCount = parsedRows.filter((r) => r.errors.length === 0).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">
            Centralized master product catalogue · {filtered.length} shown
            {!isAdmin && (
              <span className="inline-flex items-center gap-1 ml-2 text-xs text-slate-500">
                <Lock className="w-3 h-3" /> Read-only (Admin managed)
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => handleExport('csv')} className={btnSecondaryCls}>
            <Download className="w-4 h-4" /> Export CSV
          </button>
          <button type="button" onClick={() => handleExport('xlsx')} className={btnSecondaryCls}>
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
          {isAdmin && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileSelected}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={btnSecondaryCls}
              >
                <Upload className="w-4 h-4" /> Import CSV / Excel
              </button>
              <button type="button" onClick={openCreate} className={btnPrimaryCls}>
                <Plus className="w-4 h-4" /> Add Product
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, HSN/SAC, or description..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={`${inputCls} sm:w-48`}
        >
          <option value="all">All categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <div className="flex items-center bg-slate-100 p-0.5 rounded-md shrink-0">
          {(['active', 'archived', 'all'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-xs font-medium rounded capitalize transition-colors ${
                statusFilter === s
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Catalogue Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Product / Description</th>
                <th className="py-2.5 px-4">SKU / HSN</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4">Unit</th>
                <th className="py-2.5 px-4 text-right">Unit Price</th>
                <th className="py-2.5 px-4 text-right">GST</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows rows={6} cols={8} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      title="No products in this view"
                      description={
                        isAdmin
                          ? 'Add master products manually or import a CSV/Excel catalogue.'
                          : 'Ask your workspace administrator to publish products to the master catalogue.'
                      }
                      actionLabel={isAdmin ? 'Add Product' : undefined}
                      onAction={isAdmin ? openCreate : undefined}
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={p.id}
                    className={`hover:bg-slate-50 transition-colors ${p.status === 'archived' ? 'opacity-65' : ''}`}
                  >
                    <td className="py-3 px-4 max-w-[320px]">
                      <p className="font-medium text-slate-900">{p.name}</p>
                      {p.description && (
                        <p className="text-xs text-slate-500 truncate">{p.description}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-700 whitespace-nowrap">
                      <p>{p.sku}</p>
                      {p.hsnCode && <p className="text-slate-400">HSN {p.hsnCode}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {p.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{p.unit}</td>
                    <td className="py-3 px-4 text-right font-mono font-medium tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCurrency(p.unitPrice, company.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {p.gstRate}%
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span className={p.status === 'active' ? 'text-emerald-700' : 'text-slate-500'}>
                        {p.status === 'active' ? 'Active' : 'Archived'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openHistory(p)}
                          title="View price & change history"
                          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              title="Edit master product"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleArchive(p)}
                              title={p.status === 'active' ? 'Archive product' : 'Restore product'}
                              className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded"
                            >
                              {p.status === 'active' ? (
                                <Archive className="w-4 h-4" />
                              ) : (
                                <RotateCcw className="w-4 h-4" />
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Add/Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Master Product' : 'Add Master Product'}
        subtitle="Price or GST updates affect new quotations only; historical quotation snapshots remain unchanged."
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setFormOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" form="product-form" disabled={saving} className={btnPrimaryCls}>
              {saving ? 'Saving...' : editing ? 'Save changes' : 'Add product'}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSave} className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={labelCls}>Product / Service Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="AC Variable Frequency Drive 5.5kW"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Product Code / SKU *</label>
            <input
              required
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
              placeholder="DRV-VFD-550"
              className={`${inputCls} font-mono uppercase`}
            />
          </div>
          <div>
            <label className={labelCls}>HSN / SAC Code</label>
            <input
              value={form.hsnCode}
              onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
              placeholder="8504"
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>Category *</label>
            <input
              required
              list="product-categories"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder="Automation Hardware"
              className={inputCls}
            />
            <datalist id="product-categories">
              {categories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelCls}>Unit of Measurement</label>
            <select
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className={inputCls}
            >
              {PRODUCT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Unit Selling Price ({company.currency}) *</label>
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={form.unitPrice}
              onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
              placeholder="0.00"
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className={labelCls}>GST Percentage (%) *</label>
            <select
              value={GST_RATES.includes(Number(form.gstRate) as 0 | 5 | 12 | 18 | 28) ? form.gstRate : 'custom'}
              onChange={(e) => {
                if (e.target.value !== 'custom') setForm({ ...form, gstRate: e.target.value });
              }}
              className={`${inputCls} font-mono`}
            >
              {GST_RATES.map((r) => (
                <option key={r} value={String(r)}>
                  {r}%
                </option>
              ))}
              {!GST_RATES.includes(Number(form.gstRate) as 0 | 5 | 12 | 18 | 28) && (
                <option value="custom">{form.gstRate}% (custom)</option>
              )}
            </select>
          </div>
          <div>
            <label className={labelCls}>Availability Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as ProductStatus })}
              className={inputCls}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Description</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Technical specifications and commercial description shown on quotations..."
              className={inputCls}
            />
          </div>
        </form>
      </Modal>

      {/* Product Change History Modal */}
      <Modal
        open={Boolean(historyProduct)}
        onClose={() => setHistoryProduct(null)}
        title={`Change History — ${historyProduct?.sku || ''}`}
        subtitle={historyProduct?.name}
        size="lg"
      >
        {loadingHistory ? (
          <p className="text-sm text-slate-500 py-6 text-center">Loading history...</p>
        ) : historyEntries.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No change history recorded for this product yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
            {historyEntries.map((h) => (
              <div key={h.id} className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 capitalize">{h.action}</p>
                  <p className="text-slate-700 mt-0.5">{h.summary}</p>
                  {typeof h.previousPrice === 'number' && typeof h.newPrice === 'number' && h.previousPrice !== h.newPrice && (
                    <p className="font-mono text-slate-600 mt-1">
                      Price: {formatCurrency(h.previousPrice, company.currency)} →{' '}
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(h.newPrice, company.currency)}
                      </span>
                    </p>
                  )}
                </div>
                <div className="sm:text-right text-slate-500 shrink-0">
                  <p>{h.changedByName}</p>
                  <p className="font-mono">
                    {h.createdAt?.toDate ? h.createdAt.toDate().toLocaleString() : 'Just now'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Bulk Import Preview Modal */}
      <Modal
        open={importOpen}
        onClose={() => !importing && setImportOpen(false)}
        title="Bulk Import Master Products"
        subtitle="Review validated rows before committing to the centralized product catalogue."
        size="xl"
        footer={
          <>
            <button type="button" onClick={downloadProductImportTemplate} className={btnSecondaryCls}>
              <Download className="w-4 h-4" /> Template
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              disabled={importing}
              className={btnSecondaryCls}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={commitImport}
              disabled={importing || parsing || validImportCount === 0}
              className={btnPrimaryCls}
            >
              {importing ? 'Importing...' : `Import ${validImportCount} Valid Products`}
            </button>
          </>
        }
      >
        {parsing ? (
          <p className="text-sm text-slate-500 py-8 text-center">Parsing spreadsheet rows...</p>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Parsed <span className="font-semibold">{parsedRows.length}</span> rows ·{' '}
              <span className="font-semibold text-emerald-700">{validImportCount} valid</span> ·{' '}
              <span className="font-semibold text-red-700">
                {parsedRows.length - validImportCount} with errors
              </span>
            </p>
            <div className="border border-slate-200 rounded-md overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3 text-right">Price</th>
                    <th className="py-2 px-3 text-right">GST</th>
                    <th className="py-2 px-3">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedRows.map((r) => (
                    <tr key={r.rowNumber} className={r.errors.length ? 'bg-red-50/40' : ''}>
                      <td className="py-2 px-3 font-mono text-slate-500">{r.rowNumber}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{r.name || '-'}</td>
                      <td className="py-2 px-3 font-mono text-slate-700">{r.sku || '-'}</td>
                      <td className="py-2 px-3 text-slate-600">{r.category}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(r.unitPrice, company.currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{r.gstRate}%</td>
                      <td className="py-2 px-3">
                        {r.errors.length ? (
                          <span className="text-red-700 font-medium">{r.errors.join(', ')}</span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
