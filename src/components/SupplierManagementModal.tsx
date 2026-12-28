import React, { useState, useEffect, useMemo } from 'react';
import { Supplier } from '../types';
import {
  loadSuppliers,
  saveOrUpdateSupplier,
  deleteSupplier,
  getActiveStorePhone,
} from '../utils/storage';
import { saveSuppliersInstantly, deleteSupplierOnServer } from '../utils/syncService';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  Truck,
  Plus,
  Search,
  Phone,
  MessageCircle,
  MapPin,
  Building,
  User,
  CreditCard,
  FileText,
  Trash2,
  Edit2,
  X,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Layers,
  ArrowUpDown,
  ArrowLeft,
} from 'lucide-react';

interface SupplierManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStorePhone?: string;
  onBackToPos?: () => void;
}

export const SupplierManagementModal: React.FC<SupplierManagementModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  onBackToPos,
}) => {
  const effectivePhone = activeStorePhone || getActiveStorePhone();
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => loadSuppliers(effectivePhone));
  const [searchQuery, setSearchQuery] = useState('');
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    whatsapp: '',
    address: '',
    categories: '',
    outstandingBalance: '',
    bankAccountDetails: '',
    notes: '',
  });

  // Keep suppliers state in sync with local storage & external SSE events
  useEffect(() => {
    if (!isOpen) return;
    const reload = () => {
      setSuppliers(loadSuppliers(effectivePhone));
    };
    reload();

    const handleSuppliersUpdated = (e: any) => {
      if (Array.isArray(e.detail)) {
        setSuppliers(e.detail);
      } else {
        reload();
      }
    };

    const handleDataSynced = () => {
      reload();
    };

    window.addEventListener('sahanya_suppliers_updated', handleSuppliersUpdated);
    window.addEventListener('sahanya_data_synced', handleDataSynced);

    return () => {
      window.removeEventListener('sahanya_suppliers_updated', handleSuppliersUpdated);
      window.removeEventListener('sahanya_data_synced', handleDataSynced);
    };
  }, [isOpen, effectivePhone]);

  // Reset form
  const resetForm = () => {
    setFormData({
      name: '',
      contactPerson: '',
      phone: '',
      whatsapp: '',
      address: '',
      categories: '',
      outstandingBalance: '',
      bankAccountDetails: '',
      notes: '',
    });
    setEditingSupplier(null);
    setIsAddFormOpen(false);
  };

  const handleOpenAdd = () => {
    resetForm();
    setIsAddFormOpen(true);
  };

  const handleEdit = (sup: Supplier) => {
    setEditingSupplier(sup);
    setFormData({
      name: sup.name,
      contactPerson: sup.contactPerson || '',
      phone: sup.phone,
      whatsapp: sup.whatsapp || '',
      address: sup.address || '',
      categories: sup.categories || '',
      outstandingBalance: sup.outstandingBalance ? String(sup.outstandingBalance) : '',
      bankAccountDetails: sup.bankAccountDetails || '',
      notes: sup.notes || '',
    });
    setIsAddFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.phone.trim()) {
      setStatusNotice('⚠️ කරුණාකර ආයතනයේ නම සහ දුරකථන අංකය ඇතුළත් කරන්න');
      setTimeout(() => setStatusNotice(null), 3000);
      return;
    }

    setIsSaving(true);
    try {
      const saved = saveOrUpdateSupplier(
        {
          id: editingSupplier?.id,
          name: formData.name.trim(),
          contactPerson: formData.contactPerson.trim(),
          phone: formData.phone.trim(),
          whatsapp: formData.whatsapp.trim() || formData.phone.trim(),
          address: formData.address.trim(),
          categories: formData.categories.trim(),
          outstandingBalance: parseFloat(formData.outstandingBalance) || 0,
          bankAccountDetails: formData.bankAccountDetails.trim(),
          notes: formData.notes.trim(),
        },
        effectivePhone
      );

      const all = loadSuppliers(effectivePhone);
      setSuppliers(all);

      // Instantly broadcast to all 10 connected devices via server database
      await saveSuppliersInstantly(all, effectivePhone);

      setStatusNotice(`✅ "${saved.name}" සැපයුම්කරු සාර්ථකව සුරකින ලදී (සියලුම Device වලට Auto-Sync විය)`);
      setTimeout(() => setStatusNotice(null), 3500);
      resetForm();
    } catch {
      setStatusNotice('⚠️ සුරැකීමේදී දෝෂයක් ඇති විය');
      setTimeout(() => setStatusNotice(null), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`ඔබට "${name}" සැපයුම්කරු ඉවත් කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?`)) {
      return;
    }

    try {
      deleteSupplier(id, effectivePhone);
      const all = loadSuppliers(effectivePhone);
      setSuppliers(all);
      await deleteSupplierOnServer(id, effectivePhone);
      setStatusNotice(`✓ "${name}" සැපයුම්කරු සාර්ථකව ඉවත් කරන ලදී`);
      setTimeout(() => setStatusNotice(null), 3000);
    } catch {
      setStatusNotice('⚠️ ඉවත් කිරීමේදී දෝෂයක් ඇති විය');
      setTimeout(() => setStatusNotice(null), 3000);
    }
  };

  // Filtered suppliers
  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.contactPerson && s.contactPerson.toLowerCase().includes(q)) ||
        s.phone.includes(q) ||
        (s.whatsapp && s.whatsapp.includes(q)) ||
        (s.categories && s.categories.toLowerCase().includes(q)) ||
        (s.address && s.address.toLowerCase().includes(q))
    );
  }, [suppliers, searchQuery]);

  // Statistics
  const totalOutstanding = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + (Number(s.outstandingBalance) || 0), 0);
  }, [suppliers]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-500/20 text-teal-400 border border-teal-500/30 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-white leading-tight">
                  තොග සපයන ආයතන (Stock Suppliers & Distributors)
                </h2>
                <span className="inline-flex items-center gap-1 text-[10px] bg-teal-950 border border-teal-600/50 text-teal-300 px-2 py-0.5 rounded-full font-mono">
                  <Smartphone className="w-2.5 h-2.5" />
                  {effectivePhone} (10 Devices Auto-Sync)
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                තොග බෙදාහරින්නන්, ඩීලර්ලා සහ ගෙවීමට ඇති ණය විස්තර කළමනාකරණය
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="suppliers-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>ආපසු POS</span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Notification */}
        {statusNotice && (
          <div className="bg-emerald-950/80 border-b border-emerald-600/50 px-4 py-2 text-emerald-200 text-xs font-semibold flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Top Summary Bar */}
        <div className="bg-slate-950/60 border-b border-slate-800/80 px-4 py-2.5 flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-1.5 text-slate-300">
              <Building className="w-4 h-4 text-teal-400" />
              <span>ලියාපදිංචි ආයතන:</span>
              <span className="font-bold text-teal-300 font-mono text-sm">{suppliers.length}</span>
            </div>

            <div className="flex items-center gap-1.5 text-slate-300">
              <CreditCard className="w-4 h-4 text-rose-400" />
              <span>ආයතනවලට ගෙවීමට ඇති මුළු ණය:</span>
              <span className="font-bold text-rose-400 font-mono text-sm">
                Rs. {formatLKR(totalOutstanding)}
              </span>
            </div>
          </div>

          {!isAddFormOpen && (
            <button
              onClick={handleOpenAdd}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow-md shadow-emerald-950/50 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>නව සැපයුම්කරුවෙකු එක්කරන්න</span>
            </button>
          )}
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 flex flex-col gap-3">
          {/* Add / Edit Form Modal */}
          {isAddFormOpen && (
            <form
              onSubmit={handleSave}
              className="bg-slate-950 border border-teal-500/40 rounded-xl p-3.5 flex flex-col gap-3 shadow-xl animate-fadeIn"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-teal-400" />
                  <h3 className="font-bold text-slate-100 text-xs sm:text-sm">
                    {editingSupplier ? 'සැපයුම්කරුගේ විස්තර සංශෝධනය (Edit Supplier)' : 'නව තොග සැපයුම්කරුවෙකු එක්කිරීම (Add New Supplier)'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-slate-400 hover:text-slate-200 text-xs cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {/* Supplier Name */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <Building className="w-3.5 h-3.5 text-teal-400" />
                    <span>ආයතනයේ / සැපයුම්කරුගේ නම *</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="උදා: මල්බන් නියෝජිත, සිසිල් වෙළඳ"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Contact Person */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-indigo-400" />
                    <span>නියෝජිත / සම්බන්ධීකාරකගේ නම</span>
                  </label>
                  <input
                    type="text"
                    placeholder="උදා: සුනිල් පෙරේරා"
                    value={formData.contactPerson}
                    onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Phone */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-emerald-400" />
                    <span>දුරකථන අංකය (Phone) *</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="උදා: 0771234567"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* WhatsApp */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <MessageCircle className="w-3.5 h-3.5 text-green-400" />
                    <span>WhatsApp අංකය</span>
                  </label>
                  <input
                    type="text"
                    placeholder="හිස්ව තැබුවහොත් දුරකථන අංකය ගනී"
                    value={formData.whatsapp}
                    onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Categories */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    <span>සපයන භාණ්ඩ වර්ග (Categories)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="උදා: බිස්කට්, චොකලට්, බීම, තෙල්"
                    value={formData.categories}
                    onChange={(e) => setFormData({ ...formData, categories: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Outstanding Balance */}
                <div className="flex flex-col gap-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-rose-400" />
                    <span>ආයතනයට ගෙවිය යුතු ණය මුදල (LKR)</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={formData.outstandingBalance}
                    onChange={(e) => setFormData({ ...formData, outstandingBalance: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-rose-300 font-mono font-bold focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Address */}
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-red-400" />
                    <span>ලිපිනය / නගරය (Address)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="උදා: නො: 45, කොළඹ පාර, නුවර"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Bank Account Details */}
                <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-blue-400" />
                    <span>බැංකු ගිණුම් විස්තර (Bank Details)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="බැංකුව, ගිණුම් අංකය, නම"
                    value={formData.bankAccountDetails}
                    onChange={(e) => setFormData({ ...formData, bankAccountDetails: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>

                {/* Notes */}
                <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
                  <label className="text-slate-300 font-semibold flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>විශේෂ සටහන් (Notes)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="උදා: බදාදා උදේ පැමිණේ, සති 2ක ණය කාලසීමාව"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>

              {/* Form Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  අවලංගු කරන්න (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold text-white bg-teal-600 hover:bg-teal-500 shadow-md shadow-teal-950 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'සුරකිමින්...' : editingSupplier ? 'සංශෝධනය සුරකින්න' : 'සැපයුම්කරු සුරකින්න'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="සැපයුම්කරුගේ නම, දුරකථන අංකය, භාණ්ඩ වර්ගය හෝ නගරය සොයන්න..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-teal-500 transition-colors"
            />
          </div>

          {/* Supplier Cards Grid */}
          {filteredSuppliers.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center text-slate-500 gap-2">
              <Truck className="w-10 h-10 text-slate-600" />
              <p className="text-xs font-medium">
                {searchQuery ? 'ගැලපෙන තොග සැපයුම්කරුවන් කිසිවක් හමු නොවීය' : 'තවම කිසිදු තොග සැපයුම්කරුවෙකු ලියාපදිංචි කර නැත'}
              </p>
              {!isAddFormOpen && (
                <button
                  onClick={handleOpenAdd}
                  className="mt-1 text-teal-400 hover:text-teal-300 text-xs font-semibold underline cursor-pointer"
                >
                  + පළමු සැපයුම්කරු එක්කරන්න
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredSuppliers.map((sup) => {
                const cleanPh = sup.phone.replace(/\D/g, '');
                const cleanWa = (sup.whatsapp || sup.phone).replace(/\D/g, '');
                const intlWa = cleanWa.startsWith('0') ? '94' + cleanWa.substring(1) : cleanWa;

                return (
                  <div
                    key={sup.id}
                    className="bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl p-3 flex flex-col justify-between gap-2.5 transition-all shadow-md"
                  >
                    <div>
                      {/* Title & Actions */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-slate-100 text-sm leading-tight flex items-center gap-1.5">
                            <Building className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                            <span>{sup.name}</span>
                          </h4>
                          {sup.contactPerson && (
                            <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                              <User className="w-3 h-3 text-indigo-400 shrink-0" />
                              <span>{sup.contactPerson}</span>
                            </p>
                          )}
                        </div>

                        {/* Edit & Delete Buttons */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleEdit(sup)}
                            className="p-1 rounded text-slate-400 hover:text-teal-300 hover:bg-slate-800 transition-colors cursor-pointer"
                            title="සංශෝධනය"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(sup.id, sup.name)}
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors cursor-pointer"
                            title="ඉවත් කරන්න"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Details */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2 text-[11px] text-slate-300">
                        {/* Phone */}
                        <div className="flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                          <a
                            href={`tel:${cleanPh}`}
                            className="font-mono text-emerald-300 hover:underline"
                            title="ඇමතුමක් ලබාගන්න"
                          >
                            {sup.phone}
                          </a>
                        </div>

                        {/* WhatsApp */}
                        <div className="flex items-center gap-1.5">
                          <MessageCircle className="w-3 h-3 text-green-400 shrink-0" />
                          <a
                            href={`https://wa.me/${intlWa}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-green-300 hover:underline flex items-center gap-0.5"
                            title="WhatsApp පණිවිඩයක් යවන්න"
                          >
                            <span>WhatsApp</span>
                          </a>
                        </div>

                        {/* Categories */}
                        {sup.categories && (
                          <div className="flex items-center gap-1.5 sm:col-span-2 text-slate-400">
                            <Layers className="w-3 h-3 text-amber-400 shrink-0" />
                            <span className="truncate">{sup.categories}</span>
                          </div>
                        )}

                        {/* Address */}
                        {sup.address && (
                          <div className="flex items-center gap-1.5 sm:col-span-2 text-slate-400">
                            <MapPin className="w-3 h-3 text-rose-400 shrink-0" />
                            <span className="truncate">{sup.address}</span>
                          </div>
                        )}

                        {/* Bank Details */}
                        {sup.bankAccountDetails && (
                          <div className="flex items-center gap-1.5 sm:col-span-2 text-blue-300 bg-blue-950/30 px-2 py-0.5 rounded border border-blue-900/40 text-[10.5px]">
                            <CreditCard className="w-3 h-3 text-blue-400 shrink-0" />
                            <span className="truncate">{sup.bankAccountDetails}</span>
                          </div>
                        )}

                        {/* Notes */}
                        {sup.notes && (
                          <div className="flex items-center gap-1.5 sm:col-span-2 text-slate-400 italic text-[10.5px]">
                            <FileText className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{sup.notes}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Status / Debt info */}
                    <div className="pt-2 border-t border-slate-900 flex items-center justify-between text-xs">
                      <span className="text-slate-400 text-[10.5px]">ගෙවීමට ඇති ශේෂය:</span>
                      <span
                        className={`font-mono font-bold text-xs ${
                          (sup.outstandingBalance || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        Rs. {formatLKR(sup.outstandingBalance || 0)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            <span>තොග සපයන ආයතන දත්ත දුරකථන අංකයට අයත් සියලුම උපාංග අතර තත්‍ය කාලීනව (Real-time) හුවමාරු වේ.</span>
          </div>

          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors cursor-pointer"
          >
            වසන්න (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
