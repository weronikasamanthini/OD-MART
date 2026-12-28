import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserPlus,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  X,
  Check,
  UserCheck,
  Wallet,
  Banknote,
  FileText,
  Printer,
  Landmark,
  Receipt,
  Calendar,
  History,
  Usb,
  CreditCard,
  ArrowLeft,
} from 'lucide-react';
import {
  Employee,
  StaffRole,
  PayrollPaymentRecord,
  PayrollPaymentType,
  StoreSettings,
} from '../types';
import {
  loadEmployees,
  saveOrUpdateEmployee,
  deleteEmployee,
  loadPayrolls,
  saveOrUpdatePayroll,
  deletePayroll,
  generateNextPaySlipNumber,
  saveOrUpdateExpense,
  saveOrUpdateBankTransaction,
  loadCustomBanks,
  DEFAULT_SRI_LANKAN_BANKS,
  loadStoreSettings,
  getSriLankaDateTime,
  getCurrentUser,
} from '../utils/storage';
import { formatLKR } from '../utils/barcodeDecoder';
import { syncWithServer } from '../utils/syncService';
import {
  printPaySlipDirectSilent,
  isWebSerialSupported,
  isWebUsbSupported,
} from '../utils/directUsbPrinter';
import { useLanguage } from '../context/LanguageContext';

interface EmployeeManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdminPinChanged?: () => void;
  activeStorePhone?: string | null;
  onBackToPos?: () => void;
}

type ModalTab = 'staff' | 'payroll' | 'history';

export const EmployeeManagementModal: React.FC<EmployeeManagementModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  onBackToPos,
}) => {
  const { language } = useLanguage();
  const effectivePhone = activeStorePhone || undefined;

  const slNow = getSriLankaDateTime();
  const todayStr = slNow.dateStr;
  const currentMonthStr = todayStr.substring(0, 7);

  // Active tab
  const [activeTab, setActiveTab] = useState<ModalTab>('staff');

  // Shared lists
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollPaymentRecord[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() =>
    loadStoreSettings(effectivePhone)
  );
  const [customBanks, setCustomBanks] = useState(() => loadCustomBanks(effectivePhone));

  // Employee registration/edit state
  const [isEditingId, setIsEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('cashier');
  const [basicSalaryInput, setBasicSalaryInput] = useState('');
  const [epfNumberInput, setEpfNumberInput] = useState('');
  const [pin, setPin] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Inline delete confirm IDs (avoids window.confirm inside iframe)
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);
  const [confirmDeletePayrollId, setConfirmDeletePayrollId] = useState<string | null>(null);

  // Payroll payment form state
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [paymentType, setPaymentType] = useState<PayrollPaymentType>('salary');
  const [payMonth, setPayMonth] = useState(currentMonthStr);
  const [payDate, setPayDate] = useState(todayStr);
  const [payBasicSalary, setPayBasicSalary] = useState('');
  const [payAllowances, setPayAllowances] = useState('');
  const [payOvertime, setPayOvertime] = useState('');
  const [advanceAmountInput, setAdvanceAmountInput] = useState('');
  const [advanceDeductedInput, setAdvanceDeductedInput] = useState('');
  const [otherDeductionsInput, setOtherDeductionsInput] = useState('');

  // EPF / ETF percentages
  const [includeEpfEtfOnAdvance, setIncludeEpfEtfOnAdvance] = useState(false);
  const [epfEmployeePct, setEpfEmployeePct] = useState('8');
  const [epfEmployerPct, setEpfEmployerPct] = useState('12');
  const [etfEmployerPct, setEtfEmployerPct] = useState('3');

  // Payment method & source
  const [payMethod, setPayMethod] = useState<'cash' | 'cheque'>('cash');
  const [cashSource, setCashSource] = useState<'cashier' | 'bank'>('cashier');
  const [selectedBank, setSelectedBank] = useState<string>(DEFAULT_SRI_LANKAN_BANKS[0].short);
  const [chequeNumber, setChequeNumber] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // History filters
  const [historyMonthFilter, setHistoryMonthFilter] = useState<string>(currentMonthStr);
  const [historyEmpFilter, setHistoryEmpFilter] = useState<string>('all');

  // Pay slip print preview modal
  const [activePaySlip, setActivePaySlip] = useState<PayrollPaymentRecord | null>(null);
  const [previewMode, setPreviewMode] = useState<'80mm' | 'a4'>('a4');
  const [isPrinting, setIsPrinting] = useState(false);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const showFeedback = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const refreshAll = () => {
    const emps = loadEmployees(effectivePhone);
    setEmployees(emps);
    setPayrolls(loadPayrolls(effectivePhone));
    setStoreSettings(loadStoreSettings(effectivePhone));
    setCustomBanks(loadCustomBanks(effectivePhone));
  };

  useEffect(() => {
    if (isOpen) {
      refreshAll();
      resetEmployeeForm();
      setFeedback(null);
      setConfirmDeleteEmpId(null);
      setConfirmDeletePayrollId(null);
    }
  }, [isOpen, activeStorePhone]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePayrollUpdate = () => setPayrolls(loadPayrolls(effectivePhone));
    const handleEmpUpdate = () => setEmployees(loadEmployees(effectivePhone));
    window.addEventListener('sahanya_payrolls_updated', handlePayrollUpdate);
    window.addEventListener('sahanya_employees_updated', handleEmpUpdate);
    return () => {
      window.removeEventListener('sahanya_payrolls_updated', handlePayrollUpdate);
      window.removeEventListener('sahanya_employees_updated', handleEmpUpdate);
    };
  }, [isOpen, effectivePhone]);

  const allBankOptions = useMemo(() => {
    const base = DEFAULT_SRI_LANKAN_BANKS.map((b) => ({
      value: b.short,
      label: b.name,
    }));
    const custom = customBanks.map((c) => ({
      value: c.short || c.name,
      label: c.accountNumber ? `${c.name} (${c.accountNumber})` : c.name,
    }));
    return [...base, ...custom];
  }, [customBanks]);

  const resetEmployeeForm = () => {
    setIsEditingId(null);
    setName('');
    setPhone('');
    setRole('cashier');
    setBasicSalaryInput('');
    setEpfNumberInput('');
    setPin('');
    setIsActive(true);
    setNotes('');
    setShowPin(false);
  };

  const handleEditClick = (emp: Employee) => {
    setIsEditingId(emp.id);
    setName(emp.name);
    setPhone(emp.phone);
    setRole(emp.role);
    setBasicSalaryInput(emp.basicSalary ? String(emp.basicSalary) : '');
    setEpfNumberInput(emp.epfNumber || '');
    setPin(emp.pin);
    setIsActive(emp.isActive);
    setNotes(emp.notes || '');
    setConfirmDeleteEmpId(null);
  };

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showFeedback(
        'error',
        language === 'si' ? 'කරුණාකර සේවකයාගේ නම ඇතුළත් කරන්න.' : 'Please enter employee name.'
      );
      return;
    }

    if (!pin.trim() || pin.trim().length < 4) {
      showFeedback(
        'error',
        language === 'si'
          ? 'කරුණාකර අවම වශයෙන් ඉලක්කම් 4 ක PIN අංකයක් හෝ මුරපදයක් ඇතුළත් කරන්න.'
          : 'Please enter at least 4-digit PIN/password.'
      );
      return;
    }

    try {
      const parsedBasic = parseFloat(basicSalaryInput) || 0;
      saveOrUpdateEmployee({
        id: isEditingId || undefined,
        name,
        phone,
        role,
        pin,
        isActive,
        basicSalary: parsedBasic,
        epfNumber: epfNumberInput,
        notes,
      });

      refreshAll();
      resetEmployeeForm();
      showFeedback(
        'success',
        isEditingId
          ? language === 'si'
            ? '✓ සේවක තොරතුරු සාර්ථකව යාවත්කාලීන විය!'
            : '✓ Employee updated successfully!'
          : language === 'si'
          ? '✓ නව සේවකයා සාර්ථකව ලියාපදිංචි කරන ලදී!'
          : '✓ New employee registered successfully!'
      );
      syncWithServer().catch(() => {});
    } catch (err: any) {
      showFeedback('error', 'දෝෂයකි: ' + (err?.message || 'සේවකයා සුරැකීමට නොහැකි විය.'));
    }
  };

  const handleConfirmDeleteEmployee = (id: string) => {
    deleteEmployee(id);
    refreshAll();
    if (isEditingId === id) resetEmployeeForm();
    if (selectedEmpId === id) setSelectedEmpId('');
    setConfirmDeleteEmpId(null);
    showFeedback(
      'success',
      language === 'si' ? '✓ සේවක ගිණුම ඉවත් කරන ලදී.' : '✓ Employee deleted successfully.'
    );
    syncWithServer().catch(() => {});
  };

  const handleToggleActive = (emp: Employee) => {
    saveOrUpdateEmployee({
      ...emp,
      isActive: !emp.isActive,
    });
    refreshAll();
    showFeedback(
      'success',
      emp.isActive
        ? language === 'si'
          ? `✓ ${emp.name} අක්‍රීය කරන ලදී.`
          : `✓ ${emp.name} deactivated.`
        : language === 'si'
        ? `✓ ${emp.name} සක්‍රීය කරන ලදී.`
        : `✓ ${emp.name} activated.`
    );
    syncWithServer().catch(() => {});
  };

  // Compute month's advance balance for selected employee
  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) || null,
    [employees, selectedEmpId]
  );

  const employeeMonthlyAdvanceStats = useMemo(() => {
    if (!selectedEmpId || !payMonth) return { totalTaken: 0, alreadyDeducted: 0, remaining: 0 };
    const empMonthRecords = payrolls.filter(
      (p) => p.employeeId === selectedEmpId && p.month === payMonth
    );
    const totalTaken = empMonthRecords
      .filter((p) => p.paymentType === 'advance')
      .reduce((sum, p) => sum + (Number(p.netPay) || 0), 0);
    const alreadyDeducted = empMonthRecords
      .filter((p) => p.paymentType === 'salary')
      .reduce((sum, p) => sum + (Number(p.advanceDeducted) || 0), 0);
    return {
      totalTaken,
      alreadyDeducted,
      remaining: Math.max(0, totalTaken - alreadyDeducted),
    };
  }, [payrolls, selectedEmpId, payMonth]);

  // Select employee into payroll form
  const handleSelectEmployeeForPayroll = (empId: string, jumpToTab = false) => {
    setSelectedEmpId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (emp) {
      setPayBasicSalary(emp.basicSalary && emp.basicSalary > 0 ? String(emp.basicSalary) : '');
      // Auto-populate any remaining unpaid advances in current payMonth
      const empMonthRecords = payrolls.filter((p) => p.employeeId === empId && p.month === payMonth);
      const taken = empMonthRecords
        .filter((p) => p.paymentType === 'advance')
        .reduce((sum, p) => sum + (Number(p.netPay) || 0), 0);
      const deducted = empMonthRecords
        .filter((p) => p.paymentType === 'salary')
        .reduce((sum, p) => sum + (Number(p.advanceDeducted) || 0), 0);
      const rem = Math.max(0, taken - deducted);
      setAdvanceDeductedInput(rem > 0 ? String(rem) : '');
    } else {
      setPayBasicSalary('');
      setAdvanceDeductedInput('');
    }
    if (jumpToTab) {
      setActiveTab('payroll');
    }
  };

  // Live Payroll Calculation
  const payrollCalc = useMemo(() => {
    const basic = Math.max(0, parseFloat(payBasicSalary) || 0);
    const allowances = Math.max(0, parseFloat(payAllowances) || 0);
    const overtime = Math.max(0, parseFloat(payOvertime) || 0);
    const advPay = Math.max(0, parseFloat(advanceAmountInput) || 0);
    const advDeducted = Math.max(0, parseFloat(advanceDeductedInput) || 0);
    const otherDed = Math.max(0, parseFloat(otherDeductionsInput) || 0);

    const empEpfPct = Math.max(0, parseFloat(epfEmployeePct) || 0);
    const erEpfPct = Math.max(0, parseFloat(epfEmployerPct) || 0);
    const erEtfPct = Math.max(0, parseFloat(etfEmployerPct) || 0);

    if (paymentType === 'advance') {
      const epfEmpAmt = includeEpfEtfOnAdvance ? Math.round((advPay * empEpfPct) / 100) : 0;
      const epfErAmt = includeEpfEtfOnAdvance ? Math.round((advPay * erEpfPct) / 100) : 0;
      const etfErAmt = includeEpfEtfOnAdvance ? Math.round((advPay * erEtfPct) / 100) : 0;
      const netPay = Math.max(0, advPay - epfEmpAmt);
      return {
        basicSalary: 0,
        allowances: 0,
        overtimePay: 0,
        grossPay: advPay,
        epfEmployeePercent: includeEpfEtfOnAdvance ? empEpfPct : 0,
        epfEmployeeAmount: epfEmpAmt,
        epfEmployerPercent: includeEpfEtfOnAdvance ? erEpfPct : 0,
        epfEmployerAmount: epfErAmt,
        etfEmployerPercent: includeEpfEtfOnAdvance ? erEtfPct : 0,
        etfEmployerAmount: etfErAmt,
        advanceDeducted: 0,
        otherDeductions: 0,
        netPay,
      };
    }

    const grossPay = basic + allowances + overtime;
    const epfEmployeeAmount = Math.round(((basic * empEpfPct) / 100) * 100) / 100;
    const epfEmployerAmount = Math.round(((basic * erEpfPct) / 100) * 100) / 100;
    const etfEmployerAmount = Math.round(((basic * erEtfPct) / 100) * 100) / 100;
    const netPay = Math.max(0, grossPay - epfEmployeeAmount - advDeducted - otherDed);

    return {
      basicSalary: basic,
      allowances,
      overtimePay: overtime,
      grossPay,
      epfEmployeePercent: empEpfPct,
      epfEmployeeAmount,
      epfEmployerPercent: erEpfPct,
      epfEmployerAmount,
      etfEmployerPercent: erEtfPct,
      etfEmployerAmount,
      advanceDeducted: advDeducted,
      otherDeductions: otherDed,
      netPay,
    };
  }, [
    paymentType,
    payBasicSalary,
    payAllowances,
    payOvertime,
    advanceAmountInput,
    advanceDeductedInput,
    otherDeductionsInput,
    epfEmployeePct,
    epfEmployerPct,
    etfEmployerPct,
    includeEpfEtfOnAdvance,
  ]);

  const handleSavePayrollPayment = (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedEmployee) {
      showFeedback('error', 'කරුණාකර ගෙවීම සඳහා සේවකයෙකු තෝරන්න.');
      return;
    }

    if (payrollCalc.netPay <= 0) {
      showFeedback('error', 'කරුණාකර වලංගු ගෙවීම් මුදලක් (Rs. > 0) ඇතුළත් කරන්න.');
      return;
    }

    if (payMethod === 'cheque') {
      if (!selectedBank) {
        showFeedback('error', 'කරුණාකර චෙක්පතට අදාළ බැංකුව තෝරන්න.');
        return;
      }
      if (!chequeNumber.trim()) {
        showFeedback('error', 'කරුණාකර චෙක්පත් අංකය ඇතුළත් කරන්න.');
        return;
      }
    } else if (payMethod === 'cash' && cashSource === 'bank' && !selectedBank) {
      showFeedback('error', 'කරුණාකර මුදල් ලබාගත් බැංකුව තෝරන්න.');
      return;
    }

    const nowDt = getSriLankaDateTime();
    const effectiveDate = payDate || nowDt.dateStr;
    const payrollId = 'pay-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const expenseId = 'exp-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const slipNumber = generateNextPaySlipNumber(effectivePhone);
    const currentUser = getCurrentUser();
    const typeLabel = paymentType === 'advance' ? 'අත්තිකාරම් (Advance)' : 'වැටුප් (Salary)';

    let linkedBankTxId = '';

    // 1. Bank Account Transaction if Cheque OR Cash from Bank
    if (payMethod === 'cheque') {
      const chqNo = chequeNumber.trim();
      const bankTx = saveOrUpdateBankTransaction(
        {
          date: effectiveDate,
          time: nowDt.timeStr,
          bankName: selectedBank,
          type: 'cheque',
          chequeAction: 'issue',
          paymentSource: 'cheque',
          linkedExpenseId: expenseId,
          amount: payrollCalc.netPay,
          reference: chqNo,
          notes: `සේවක ${typeLabel}: ${selectedEmployee.name} (${payMonth}) | ${slipNumber}`,
          recordedBy: currentUser.name,
        },
        effectivePhone
      );
      linkedBankTxId = bankTx.id;
    } else if (payMethod === 'cash' && cashSource === 'bank') {
      const bankTx = saveOrUpdateBankTransaction(
        {
          date: effectiveDate,
          time: nowDt.timeStr,
          bankName: selectedBank,
          type: 'withdrawal',
          paymentSource: 'manual',
          linkedExpenseId: expenseId,
          amount: payrollCalc.netPay,
          reference: slipNumber,
          notes: `සේවක ${typeLabel} සඳහා බැංකු මුදල්: ${selectedEmployee.name} (${payMonth})`,
          recordedBy: currentUser.name,
        },
        effectivePhone
      );
      linkedBankTxId = bankTx.id;
    }

    // 2. Always add to Store Expenses (වියදම්)
    const expNotesParts = [
      `${typeLabel} - ${payMonth}`,
      `Slip: ${slipNumber}`,
      payMethod === 'cash'
        ? cashSource === 'cashier'
          ? 'ගෙවීම: Cashier එකෙන්'
          : `ගෙවීම: බැංකුවෙන් ලබාගත් මුදල් (${selectedBank})`
        : `චෙක්පත්: ${selectedBank} #${chequeNumber.trim()}`,
      payrollCalc.epfEmployeeAmount > 0 ? `EPF(${payrollCalc.epfEmployeePercent}%): Rs.${formatLKR(payrollCalc.epfEmployeeAmount)}` : '',
      payrollCalc.epfEmployerAmount > 0 ? `Emp EPF(${payrollCalc.epfEmployerPercent}%): Rs.${formatLKR(payrollCalc.epfEmployerAmount)}` : '',
      payrollCalc.etfEmployerAmount > 0 ? `ETF(${payrollCalc.etfEmployerPercent}%): Rs.${formatLKR(payrollCalc.etfEmployerAmount)}` : '',
      payNotes.trim(),
    ].filter(Boolean);

    saveOrUpdateExpense(
      {
        id: expenseId,
        date: effectiveDate,
        time: nowDt.timeStr,
        category: 'සේවක වැටුප් හා දීමනා',
        amount: payrollCalc.netPay,
        paymentMethod: payMethod,
        cashSource: payMethod === 'cash' ? cashSource : undefined,
        bankName: payMethod === 'cheque' || cashSource === 'bank' ? selectedBank : '',
        chequeNumber: payMethod === 'cheque' ? chequeNumber.trim() : '',
        linkedBankTxId,
        linkedPayrollId: payrollId,
        recipient: selectedEmployee.name,
        notes: expNotesParts.join(' | '),
        recordedBy: currentUser.name,
      },
      effectivePhone
    );

    // 3. Save Payroll Record
    const record: PayrollPaymentRecord = {
      id: payrollId,
      slipNumber,
      date: effectiveDate,
      time: nowDt.timeStr,
      month: payMonth,
      employeeId: selectedEmployee.id,
      employeeName: selectedEmployee.name,
      employeeRole: selectedEmployee.role,
      employeePhone: selectedEmployee.phone,
      epfNumber: selectedEmployee.epfNumber,
      paymentType,
      basicSalary: payrollCalc.basicSalary,
      allowances: payrollCalc.allowances,
      overtimePay: payrollCalc.overtimePay,
      epfEmployeePercent: payrollCalc.epfEmployeePercent,
      epfEmployeeAmount: payrollCalc.epfEmployeeAmount,
      epfEmployerPercent: payrollCalc.epfEmployerPercent,
      epfEmployerAmount: payrollCalc.epfEmployerAmount,
      etfEmployerPercent: payrollCalc.etfEmployerPercent,
      etfEmployerAmount: payrollCalc.etfEmployerAmount,
      advanceDeducted: payrollCalc.advanceDeducted,
      otherDeductions: payrollCalc.otherDeductions,
      grossPay: payrollCalc.grossPay,
      netPay: payrollCalc.netPay,
      paymentMethod: payMethod,
      cashSource: payMethod === 'cash' ? cashSource : undefined,
      bankName: payMethod === 'cheque' || cashSource === 'bank' ? selectedBank : undefined,
      chequeNumber: payMethod === 'cheque' ? chequeNumber.trim() : undefined,
      linkedExpenseId: expenseId,
      linkedBankTxId,
      notes: payNotes.trim() || undefined,
      recordedBy: currentUser.name,
      createdAt: new Date().toISOString(),
    };

    saveOrUpdatePayroll(record, effectivePhone);
    refreshAll();

    // Reset payment inputs (keep employee selected)
    setPayAllowances('');
    setPayOvertime('');
    setAdvanceAmountInput('');
    setAdvanceDeductedInput('');
    setOtherDeductionsInput('');
    setChequeNumber('');
    setPayNotes('');

    const successMsg =
      payMethod === 'cheque'
        ? `✓ Rs. ${formatLKR(record.netPay)} ක ${typeLabel} ගෙවීම සටහන් කර, වියදම් වලට එකතු කර ${selectedBank} බැංකු ගිණුමෙන් අඩු කරන ලදී!`
        : cashSource === 'bank'
        ? `✓ Rs. ${formatLKR(record.netPay)} ක ${typeLabel} ගෙවීම සටහන් කර, වියදම් වලට එකතු කර ${selectedBank} බැංකු ගිණුමෙන් අඩු කරන ලදී!`
        : `✓ Rs. ${formatLKR(record.netPay)} ක ${typeLabel} ගෙවීම සටහන් කර, වියදම් වලට එකතු කර දවසේ Cashier එකේ මුදලින් අඩු කරන ලදී!`;

    showFeedback('success', successMsg);
    setActivePaySlip(record);
    syncWithServer().catch(() => {});
  };

  const handleConfirmDeletePayroll = (id: string) => {
    deletePayroll(id, effectivePhone);
    refreshAll();
    setConfirmDeletePayrollId(null);
    if (activePaySlip?.id === id) setActivePaySlip(null);
    showFeedback('success', '🗑️ වැටුප්/අත්තිකාරම් ගෙවීම සහ අදාළ වියදම්/බැංකු සටහන් ඉවත් කරන ලදී.');
    syncWithServer().catch(() => {});
  };

  // Filtered payroll history
  const filteredPayrolls = useMemo(() => {
    return payrolls.filter((p) => {
      if (historyMonthFilter && p.month !== historyMonthFilter) return false;
      if (historyEmpFilter !== 'all' && p.employeeId !== historyEmpFilter) return false;
      return true;
    });
  }, [payrolls, historyMonthFilter, historyEmpFilter]);

  const historySummary = useMemo(() => {
    let salaries = 0;
    let advances = 0;
    let epfTotal = 0;
    let etfTotal = 0;
    let netDisbursed = 0;

    filteredPayrolls.forEach((p) => {
      netDisbursed += Number(p.netPay) || 0;
      if (p.paymentType === 'advance') {
        advances += Number(p.netPay) || 0;
      } else {
        salaries += Number(p.netPay) || 0;
      }
      epfTotal += (Number(p.epfEmployeeAmount) || 0) + (Number(p.epfEmployerAmount) || 0);
      etfTotal += Number(p.etfEmployerAmount) || 0;
    });

    return { salaries, advances, epfTotal, etfTotal, netDisbursed };
  }, [filteredPayrolls]);

  // Pay Slip Print Engine (XP-80T 80mm OR Normal A4 via @media print, NO window.open)
  const triggerPaySlipPrint = (mode: '80mm' | 'a4') => {
    if (isPrinting || !activePaySlip) return;
    setPreviewMode(mode);
    setIsPrinting(true);

    document.body.classList.remove(
      'paper-58mm',
      'paper-80mm',
      'paper-auto',
      'paper-a4',
      'printing-payslip',
      'payslip-80mm',
      'payslip-a4'
    );
    document.body.classList.add('printing-payslip', mode === '80mm' ? 'payslip-80mm' : 'payslip-a4');

    let styleEl = document.getElementById('pos-thermal-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'pos-thermal-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.innerHTML =
      mode === '80mm'
        ? `@page { size: 80mm auto; margin: 0mm !important; }`
        : `@page { size: A4 portrait; margin: 12mm !important; }`;

    const cleanup = () => {
      setIsPrinting(false);
      document.body.classList.remove('printing-payslip', 'payslip-80mm', 'payslip-a4');
      if (styleEl) {
        styleEl.innerHTML = `@page { size: 80mm auto; margin: 0mm !important; }`;
      }
    };

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      cleanup();
    };
    window.addEventListener('afterprint', handleAfterPrint, { once: true });

    setTimeout(() => {
      try {
        window.print();
      } catch (err) {
        console.error('Pay slip print error:', err);
      } finally {
        setTimeout(cleanup, 1200);
      }
    }, 150);
  };

  const handleDirectUsbPaySlipPrint = async () => {
    if (!activePaySlip) return;
    const res = await printPaySlipDirectSilent(activePaySlip, storeSettings);
    if (res.success) {
      showFeedback('success', res.message);
    } else {
      // Fall back smoothly to XP-80T browser print dialog
      showFeedback('error', res.message);
      triggerPaySlipPrint('80mm');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="employee-management-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-3 bg-slate-950/85 backdrop-blur-md animate-fadeIn select-none"
    >
      <div className="relative w-full max-w-5xl max-h-[92vh] bg-slate-900 border-2 border-emerald-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-slate-100 no-print">
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-900 p-3.5 sm:p-4 border-b border-emerald-500/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/40 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-emerald-300 flex items-center gap-2">
                <span>
                  {language === 'si'
                    ? 'සේවකයින් සහ වැටුප් කළමනාකරණය (Employees & Payroll)'
                    : 'Employees & Payroll Management'}
                </span>
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400">
                {language === 'si'
                  ? 'සේවක ලියාපදිංචිය, පඩි ගෙවීම්, අත්තිකාරම් (Advance), EPF/ETF සහ Pay Slip මුද්‍රණය'
                  : 'Staff registration, salaries, advances, EPF/ETF & Pay Slip printing'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="employees-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{language === 'si' ? 'ආපසු POS' : 'Back to POS'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="වසන්න (Close)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 pt-2.5 bg-slate-950/70 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('staff')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap border-b-2 ${
              activeTab === 'staff'
                ? 'bg-slate-900 text-emerald-300 border-emerald-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>සේවක ලියාපදිංචිය ({employees.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payroll')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap border-b-2 ${
              activeTab === 'payroll'
                ? 'bg-slate-900 text-amber-300 border-amber-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>පඩි / Advance සහ EPF/ETF ගෙවීම්</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap border-b-2 ${
              activeTab === 'history'
                ? 'bg-slate-900 text-sky-300 border-sky-400'
                : 'text-slate-400 hover:text-slate-200 border-transparent'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>ගෙවීම් ඉතිහාසය & Pay Slip ({payrolls.length})</span>
          </button>
        </div>

        {/* Global Feedback Banner */}
        {feedback && (
          <div
            className={`mx-4 mt-3 p-2.5 rounded-xl text-xs flex items-center gap-2 shrink-0 ${
              feedback.type === 'success'
                ? 'bg-emerald-950/80 text-emerald-200 border border-emerald-500/50'
                : 'bg-rose-950/80 text-rose-200 border border-rose-500/50'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="flex-1">{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* ================= TAB 1: STAFF REGISTRATION ================= */}
          {activeTab === 'staff' && (
            <>
              <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-2.5 text-xs text-emerald-300 flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>ආරක්ෂිතයි:</strong> මෙහි සේවකයින් ලියාපදිංචි කර මූලික වැටුප හා EPF අංකය සටහන් කළ විට පඩි, අත්තිකාරම් සහ Pay Slip පහසුවෙන් නිකුත් කළ හැක.
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column: Register / Edit Employee Form */}
                <div className="lg:col-span-5 bg-slate-950/70 border border-slate-800 rounded-xl p-4">
                  <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-3 pb-2 border-b border-slate-800">
                    <UserPlus className="w-4 h-4 text-emerald-400" />
                    <span>
                      {isEditingId ? 'සේවක තොරතුරු සංස්කරණය' : 'නව සේවකයෙකු ලියාපදිංචි කරන්න'}
                    </span>
                  </h3>

                  <form onSubmit={handleSaveEmployee} className="space-y-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        සේවකයාගේ නම (Full Name) *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="උදා: සුනිල් පෙරේරා"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          දුරකථන අංකය
                        </label>
                        <input
                          type="tel"
                          placeholder="0771234567"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          තනතුර (Role)
                        </label>
                        <select
                          value={role}
                          onChange={(e) => setRole(e.target.value as StaffRole)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                        >
                          <option value="cashier">කැෂියර් (Cashier)</option>
                          <option value="manager">කළමනාකරු (Manager)</option>
                          <option value="staff">සහායක (Store Staff)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          මූලික වැටුප (Basic Salary Rs.)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          placeholder="උදා: 45000"
                          value={basicSalaryInput}
                          onChange={(e) => setBasicSalaryInput(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-amber-300 placeholder-slate-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          EPF අංකය (EPF No.)
                        </label>
                        <input
                          type="text"
                          placeholder="උදා: EPF-1024"
                          value={epfNumberInput}
                          onChange={(e) => setEpfNumberInput(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                        <span>පිවිසුම් PIN / මුරපදය (Login PIN) *</span>
                        <span className="text-[10px] text-emerald-400">අවම ඉලක්කම් 4</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showPin ? 'text' : 'password'}
                          required
                          placeholder="උදා: 1234"
                          value={pin}
                          onChange={(e) => setPin(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 pr-9 text-xs font-mono text-emerald-300 placeholder-slate-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPin(!showPin)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-2 rounded-xl bg-slate-900 border border-slate-800">
                      <span className="text-xs text-slate-300 font-medium">සක්‍රීය තත්ත්වය:</span>
                      <button
                        type="button"
                        onClick={() => setIsActive(!isActive)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          isActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {isActive ? '✓ සක්‍රීයයි (Active)' : 'අක්‍රීයයි (Inactive)'}
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        සටහන් (Notes - Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="උදා: උදෑසන මුරය"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-1.5">
                      <button
                        type="submit"
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md shadow-emerald-950 flex items-center justify-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>{isEditingId ? 'යාවත්කාලීන කරන්න' : 'සේවකයා සුරකින්න'}</span>
                      </button>

                      {isEditingId && (
                        <button
                          type="button"
                          onClick={resetEmployeeForm}
                          className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-all cursor-pointer"
                        >
                          අවලංගු
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                {/* Right Column: Registered Employees Directory */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-emerald-400" />
                      <h3 className="text-sm font-bold text-slate-200">ලියාපදිංචි සේවක ලැයිස්තුව</h3>
                    </div>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                      මුළු ගණන: {employees.length}
                    </span>
                  </div>

                  {employees.length === 0 ? (
                    <div className="p-8 text-center bg-slate-950/40 border border-dashed border-slate-800 rounded-xl space-y-2">
                      <Users className="w-8 h-8 text-slate-600 mx-auto" />
                      <p className="text-xs text-slate-400">තවම සේවකයින් ලියාපදිංචි කර නැත.</p>
                      <p className="text-[11px] text-slate-500">
                        වම්පස පෝරමය මඟින් ඔබගේ සේවකයින්ගේ නම, මූලික වැටුප හා PIN අංක ඇතුළත් කර සුරකින්න.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                      {employees.map((emp) => (
                        <div
                          key={emp.id}
                          className={`p-3 rounded-xl border transition-all flex flex-col gap-2.5 ${
                            emp.isActive
                              ? 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                              : 'bg-slate-950/40 border-slate-900 opacity-60'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-slate-800 text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 border border-slate-700">
                                {emp.name.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="text-xs font-bold text-slate-200 flex items-center flex-wrap gap-1.5">
                                  <span>{emp.name}</span>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                      emp.role === 'admin'
                                        ? 'bg-purple-950 text-purple-300 border border-purple-800'
                                        : emp.role === 'manager'
                                        ? 'bg-blue-950 text-blue-300 border border-blue-800'
                                        : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                    }`}
                                  >
                                    {emp.role === 'cashier'
                                      ? 'කැෂියර්'
                                      : emp.role === 'manager'
                                      ? 'කළමනාකරු'
                                      : emp.role === 'admin'
                                      ? 'පරිපාලක'
                                      : 'සහායක'}
                                  </span>
                                  {!emp.isActive && (
                                    <span className="text-[10px] bg-rose-950 text-rose-400 px-1.5 py-0.5 rounded border border-rose-800">
                                      අක්‍රීයයි
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-2.5">
                                  {emp.phone && <span>📞 {emp.phone}</span>}
                                  {emp.basicSalary && emp.basicSalary > 0 ? (
                                    <span className="text-amber-300 font-mono font-semibold">
                                      💰 මූලික වැටුප: Rs. {formatLKR(emp.basicSalary)}
                                    </span>
                                  ) : null}
                                  {emp.epfNumber && (
                                    <span className="text-sky-300 font-mono">EPF: {emp.epfNumber}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center flex-wrap gap-1.5 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => handleSelectEmployeeForPayroll(emp.id, true)}
                                className="px-2.5 py-1 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1 shadow cursor-pointer"
                                title="මෙම සේවකයාට පඩි හෝ Advance ගෙවන්න"
                              >
                                <Banknote className="w-3.5 h-3.5" />
                                <span>පඩි / Advance</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleActive(emp)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                                  emp.isActive
                                    ? 'bg-slate-900 text-amber-400 border-slate-700 hover:bg-amber-950/40'
                                    : 'bg-slate-900 text-emerald-400 border-slate-700 hover:bg-emerald-950/40'
                                }`}
                              >
                                {emp.isActive ? 'අක්‍රීය' : 'සක්‍රීය'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleEditClick(emp)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-all cursor-pointer"
                                title="සංස්කරණය"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEmpId(emp.id)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 transition-all cursor-pointer"
                                title="ඉවත් කරන්න"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {confirmDeleteEmpId === emp.id && (
                            <div className="bg-rose-950/60 border border-rose-500/50 rounded-lg p-2 flex items-center justify-between gap-2 text-xs">
                              <span className="text-rose-200">
                                "{emp.name}" ඉවත් කිරීමට තහවුරු කරන්නද?
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDeleteEmployee(emp.id)}
                                  className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                                >
                                  ඔව්, ඉවත් කරන්න
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteEmpId(null)}
                                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                                >
                                  නැත
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ================= TAB 2: SALARY / ADVANCE & EPF/ETF PAYMENT ================= */}
          {activeTab === 'payroll' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {employees.length === 0 ? (
                <div className="lg:col-span-12 p-8 text-center bg-slate-950/60 border border-dashed border-slate-800 rounded-2xl space-y-3">
                  <Users className="w-10 h-10 text-slate-500 mx-auto" />
                  <p className="text-sm font-bold text-slate-300">
                    පළමුව සේවකයින් ලියාපදිංචි කරන්න
                  </p>
                  <p className="text-xs text-slate-400">
                    පඩි සහ අත්තිකාරම් ගෙවීමට පෙර අවම වශයෙන් එක් සේවකයෙකු ලියාපදිංචි කර තිබිය යුතුය.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('staff')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    සේවක ලියාපදිංචිය වෙත යන්න
                  </button>
                </div>
              ) : (
                <>
                  {/* Left: Payroll Payment Form */}
                  <form
                    onSubmit={handleSavePayrollPayment}
                    className="lg:col-span-7 bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3.5"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                        <Wallet className="w-4 h-4" />
                        <span>පඩි හා අත්තිකාරම් ගෙවීම් සටහන් කිරීම</span>
                      </h3>
                    </div>

                    {/* Employee & Payment Type */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          සේවකයා තෝරන්න (Employee) *
                        </label>
                        <select
                          required
                          value={selectedEmpId}
                          onChange={(e) => handleSelectEmployeeForPayroll(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                        >
                          <option value="">-- සේවකයෙකු තෝරන්න --</option>
                          {employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name} ({emp.role}){!emp.isActive ? ' [අක්‍රීය]' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          ගෙවීම් වර්ගය (Payment Type)
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPaymentType('salary')}
                            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              paymentType === 'salary'
                                ? 'bg-emerald-600 text-white border-emerald-400 shadow'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            පඩි ගෙවීම (Salary)
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentType('advance')}
                            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              paymentType === 'advance'
                                ? 'bg-amber-600 text-white border-amber-400 shadow'
                                : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            අත්තිකාරම් (Advance)
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Month & Payment Date */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          අදාළ මාසය (Month)
                        </label>
                        <input
                          type="month"
                          value={payMonth}
                          onChange={(e) => setPayMonth(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          ගෙවන දිනය (Payment Date)
                        </label>
                        <input
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Monthly Advance Notice Banner for Selected Employee */}
                    {selectedEmployee && employeeMonthlyAdvanceStats.totalTaken > 0 && (
                      <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-amber-200">
                          <strong>{payMonth}</strong> මාසයේ {selectedEmployee.name} ලබාගත් අත්තිකාරම්:
                          <strong className="ml-1 font-mono text-amber-300">
                            Rs. {formatLKR(employeeMonthlyAdvanceStats.totalTaken)}
                          </strong>
                          {employeeMonthlyAdvanceStats.remaining > 0 && (
                            <span className="ml-1 text-rose-300">
                              (අඩු කිරීමට ඉතිරි: Rs. {formatLKR(employeeMonthlyAdvanceStats.remaining)})
                            </span>
                          )}
                        </span>
                        {paymentType === 'salary' && employeeMonthlyAdvanceStats.remaining > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setAdvanceDeductedInput(String(employeeMonthlyAdvanceStats.remaining))
                            }
                            className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer"
                          >
                            පඩියෙන් අඩු කරන්න
                          </button>
                        )}
                      </div>
                    )}

                    {/* Salary vs Advance Inputs */}
                    {paymentType === 'salary' ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1">
                              මූලික වැටුප (Basic Rs.) *
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="0.00"
                              value={payBasicSalary}
                              onChange={(e) => setPayBasicSalary(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-emerald-300 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1">
                              දීමනා (Allowances Rs.)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="0.00"
                              value={payAllowances}
                              onChange={(e) => setPayAllowances(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1">
                              අතිකාල (Overtime Rs.)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="0.00"
                              value={payOvertime}
                              onChange={(e) => setPayOvertime(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Deductions & EPF/ETF */}
                        <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5">
                          <div className="flex items-center justify-between text-xs font-bold text-sky-300">
                            <span>EPF / ETF ප්‍රතිශත සහ වැටුප් අඩුකිරීම්</span>
                            <span className="text-[10px] text-slate-400 font-normal">
                              ශ්‍රී ලංකා සම්මත: 8% / 12% / 3%
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                සේවක EPF (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={epfEmployeePct}
                                onChange={(e) => setEpfEmployeePct(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-sky-300 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                ආයතන EPF (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={epfEmployerPct}
                                onChange={(e) => setEpfEmployerPct(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-sky-300 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                ආයතන ETF (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={etfEmployerPct}
                                onChange={(e) => setEtfEmployerPct(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-sky-300 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <div>
                              <label className="block text-[11px] font-semibold text-amber-300 mb-1">
                                අත්තිකාරම් අඩුකිරීම (Advance Deducted Rs.)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                value={advanceDeductedInput}
                                onChange={(e) => setAdvanceDeductedInput(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-300 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                වෙනත් අඩුකිරීම් (Other Deductions Rs.)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                value={otherDeductionsInput}
                                onChange={(e) => setOtherDeductionsInput(e.target.value)}
                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-amber-300 mb-1">
                            අත්තිකාරම් මුදල (Advance Amount Rs.) *
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="උදා: 5000"
                            value={advanceAmountInput}
                            onChange={(e) => setAdvanceAmountInput(e.target.value)}
                            className="w-full bg-slate-900 border border-amber-500/60 focus:border-amber-400 rounded-xl px-3 py-2.5 text-sm font-mono font-bold text-amber-300 focus:outline-none"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeEpfEtfOnAdvance}
                            onChange={(e) => setIncludeEpfEtfOnAdvance(e.target.checked)}
                            className="rounded border-slate-600"
                          />
                          <span>මෙම අත්තිකාරම් මුදලටත් EPF/ETF ({epfEmployeePct}% / {epfEmployerPct}% / {etfEmployerPct}%) ඇතුළත් කරන්න</span>
                        </label>
                      </div>
                    )}

                    {/* Payment Method & Source (Cashier vs Bank Cash vs Cheque) */}
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-700/80 space-y-2.5">
                      <label className="block text-xs font-bold text-slate-200">
                        ගෙවීම් ක්‍රමය (Payment Method) *
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPayMethod('cash')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            payMethod === 'cash'
                              ? 'bg-emerald-600 text-white border-emerald-400 shadow'
                              : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                          }`}
                        >
                          <Banknote className="w-4 h-4" />
                          <span>මුදලින් (Cash)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPayMethod('cheque')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            payMethod === 'cheque'
                              ? 'bg-blue-600 text-white border-blue-400 shadow'
                              : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                          }`}
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>චෙක්පතකින් (Cheque)</span>
                        </button>
                      </div>

                      {/* If Cash: Select Cashier Drawer OR Bank Cash */}
                      {payMethod === 'cash' && (
                        <div className="space-y-2 pt-1">
                          <label className="block text-[11px] font-semibold text-emerald-300">
                            මුදල් ලබාගන්නා ස්ථානය තෝරන්න (Cash Source):
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setCashSource('cashier')}
                              className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                cashSource === 'cashier'
                                  ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200 ring-1 ring-emerald-400/50'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                              }`}
                            >
                              <div className="text-xs font-bold flex items-center gap-1.5">
                                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Cashier එකෙන්</span>
                              </div>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                දවසේ Cashier එකේ මුදලින් අඩු වේ
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => setCashSource('bank')}
                              className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                cashSource === 'bank'
                                  ? 'bg-sky-950/80 border-sky-400 text-sky-200 ring-1 ring-sky-400/50'
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                              }`}
                            >
                              <div className="text-xs font-bold flex items-center gap-1.5">
                                <Landmark className="w-3.5 h-3.5 text-sky-400" />
                                <span>බැංකුවෙන් ලබාගත් මුදල්</span>
                              </div>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                තෝරන බැංකු ගිණුමෙන් අඩු වේ
                              </p>
                            </button>
                          </div>

                          {cashSource === 'bank' && (
                            <div className="pt-1">
                              <label className="block text-[11px] font-semibold text-sky-300 mb-1">
                                මුදල් ලබාගත් බැංකුව (Bank Account) *
                              </label>
                              <select
                                value={selectedBank}
                                onChange={(e) => setSelectedBank(e.target.value)}
                                className="w-full bg-slate-950 border border-sky-600/60 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                              >
                                {allBankOptions.map((b) => (
                                  <option key={b.value} value={b.value}>
                                    {b.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}

                      {/* If Cheque: Bank + Cheque Number */}
                      {payMethod === 'cheque' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          <div>
                            <label className="block text-[11px] font-semibold text-blue-300 mb-1">
                              බැංකුව (Bank Name) *
                            </label>
                            <select
                              value={selectedBank}
                              onChange={(e) => setSelectedBank(e.target.value)}
                              className="w-full bg-slate-950 border border-blue-600/60 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                            >
                              {allBankOptions.map((b) => (
                                <option key={b.value} value={b.value}>
                                  {b.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-blue-300 mb-1">
                              චෙක්පත් අංකය (Cheque No.) *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="උදා: 458921"
                              value={chequeNumber}
                              onChange={(e) => setChequeNumber(e.target.value)}
                              className="w-full bg-slate-950 border border-blue-600/60 rounded-xl px-3 py-2 text-xs font-mono text-blue-200 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        විශේෂ සටහන් (Notes - Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="උදා: නොවැම්බර් මස සම්පූර්ණ වැටුප"
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-extrabold shadow-lg shadow-emerald-950 flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <Printer className="w-4 h-4" />
                      <span>ගෙවීම සුරකින්න සහ Pay Slip මුද්‍රණය කරන්න</span>
                    </button>
                  </form>

                  {/* Right: Live Salary Calculation Breakdown Card */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-800 pb-2">
                        <FileText className="w-4 h-4 text-emerald-400" />
                        <span>වැටුප් හා EPF / ETF ගණනය කිරීම (Summary)</span>
                      </h4>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-400">
                          <span>සේවකයා:</span>
                          <strong className="text-slate-100">
                            {selectedEmployee ? selectedEmployee.name : 'තෝරා නැත'}
                          </strong>
                        </div>
                        <div className="flex justify-between text-slate-400">
                          <span>මාසය / වර්ගය:</span>
                          <strong className="text-amber-300">
                            {payMonth} • {paymentType === 'salary' ? 'මාසික වැටුප' : 'අත්තිකාරම්'}
                          </strong>
                        </div>
                      </div>

                      <div className="border-t border-slate-800 pt-2.5 space-y-1.5 text-xs">
                        {paymentType === 'salary' ? (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-400">මූලික වැටුප (Basic):</span>
                              <span className="font-mono text-slate-200">Rs. {formatLKR(payrollCalc.basicSalary)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">දීමනා + අතිකාල:</span>
                              <span className="font-mono text-slate-200">
                                Rs. {formatLKR(payrollCalc.allowances + payrollCalc.overtimePay)}
                              </span>
                            </div>
                            <div className="flex justify-between font-bold text-slate-200 pt-1 border-t border-slate-800/60">
                              <span>මුළු ඉපැයීම් (Gross Pay):</span>
                              <span className="font-mono">Rs. {formatLKR(payrollCalc.grossPay)}</span>
                            </div>
                            <div className="flex justify-between text-rose-300">
                              <span>සේවක EPF ({payrollCalc.epfEmployeePercent}%):</span>
                              <span className="font-mono">-Rs. {formatLKR(payrollCalc.epfEmployeeAmount)}</span>
                            </div>
                            <div className="flex justify-between text-amber-300">
                              <span>අත්තිකාරම් අඩුකිරීම:</span>
                              <span className="font-mono">-Rs. {formatLKR(payrollCalc.advanceDeducted)}</span>
                            </div>
                            {payrollCalc.otherDeductions > 0 && (
                              <div className="flex justify-between text-rose-300">
                                <span>වෙනත් අඩුකිරීම්:</span>
                                <span className="font-mono">-Rs. {formatLKR(payrollCalc.otherDeductions)}</span>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="flex justify-between text-amber-300 font-bold">
                              <span>අත්තිකාරම් මුදල:</span>
                              <span className="font-mono">Rs. {formatLKR(payrollCalc.grossPay)}</span>
                            </div>
                            {payrollCalc.epfEmployeeAmount > 0 && (
                              <div className="flex justify-between text-rose-300">
                                <span>සේවක EPF ({payrollCalc.epfEmployeePercent}%):</span>
                                <span className="font-mono">-Rs. {formatLKR(payrollCalc.epfEmployeeAmount)}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* Net Payable Box */}
                      <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/50 flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-200">
                          ගෙවිය යුතු ශුද්ධ මුදල (Net Pay):
                        </span>
                        <span className="text-lg font-black font-mono text-emerald-400">
                          Rs. {formatLKR(payrollCalc.netPay)}
                        </span>
                      </div>

                      {/* Employer EPF / ETF Box */}
                      <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-500/30 space-y-1 text-xs">
                        <div className="font-bold text-sky-300 mb-1">
                          ආයතනික EPF & ETF දායකත්වය
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>ආයතන EPF ({payrollCalc.epfEmployerPercent}%):</span>
                          <strong className="font-mono text-sky-300">
                            Rs. {formatLKR(payrollCalc.epfEmployerAmount)}
                          </strong>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>ආයතන ETF ({payrollCalc.etfEmployerPercent}%):</span>
                          <strong className="font-mono text-sky-300">
                            Rs. {formatLKR(payrollCalc.etfEmployerAmount)}
                          </strong>
                        </div>
                        <div className="flex justify-between text-slate-200 font-bold pt-1 border-t border-sky-800/40">
                          <span>මුළු EPF (සේවක + ආයතන):</span>
                          <span className="font-mono">
                            Rs. {formatLKR(payrollCalc.epfEmployeeAmount + payrollCalc.epfEmployerAmount)}
                          </span>
                        </div>
                      </div>

                      {/* Accounting Impact Summary */}
                      <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                        <div className="font-bold text-slate-200">ස්වයංක්‍රීය ගිණුම් සටහන්:</div>
                        <div>✓ ආයතනයේ වියදම් (Expenses) වෙත එකතු වේ</div>
                        {payMethod === 'cheque' ? (
                          <div className="text-blue-300">
                            ✓ චෙක්පත ({selectedBank}) බැංකු ගිණුමෙන් අඩු කර පෙන්වයි
                          </div>
                        ) : cashSource === 'bank' ? (
                          <div className="text-sky-300">
                            ✓ බැංකුවෙන් ලබාගත් මුදල ({selectedBank}) බැංකු ගිණුමෙන් අඩු වේ
                          </div>
                        ) : (
                          <div className="text-emerald-300">
                            ✓ දවසේ Cashier එකේ මුදලින් අඩු කර පෙන්වයි
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ================= TAB 3: PAYROLL HISTORY & PAY SLIPS ================= */}
          {activeTab === 'history' && (
            <div className="space-y-3.5">
              {/* Filters */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="month"
                      value={historyMonthFilter}
                      onChange={(e) => setHistoryMonthFilter(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none"
                    />
                    {historyMonthFilter && (
                      <button
                        type="button"
                        onClick={() => setHistoryMonthFilter('')}
                        className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                      >
                        සියලු මාස
                      </button>
                    )}
                  </div>

                  <select
                    value={historyEmpFilter}
                    onChange={(e) => setHistoryEmpFilter(e.target.value)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                  >
                    <option value="all">සියලුම සේවකයින්</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Quick Totals */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 font-mono">
                    පඩි: Rs. {formatLKR(historySummary.salaries)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-700/50 text-amber-300 font-mono">
                    Advance: Rs. {formatLKR(historySummary.advances)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-sky-950/60 border border-sky-700/50 text-sky-300 font-mono">
                    EPF+ETF: Rs. {formatLKR(historySummary.epfTotal + historySummary.etfTotal)}
                  </span>
                </div>
              </div>

              {/* History List */}
              {filteredPayrolls.length === 0 ? (
                <div className="p-8 text-center bg-slate-950/40 border border-dashed border-slate-800 rounded-xl space-y-2">
                  <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs text-slate-400">තෝරාගත් කාලය තුළ වැටුප් හෝ අත්තිකාරම් ගෙවීම් නොමැත.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[450px] overflow-y-auto pr-1">
                  {filteredPayrolls.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 transition-all space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center flex-wrap gap-2">
                            <span className="text-xs font-mono font-bold text-slate-300">
                              {p.slipNumber}
                            </span>
                            <span className="text-xs font-extrabold text-white">
                              {p.employeeName}
                            </span>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                                p.paymentType === 'advance'
                                  ? 'bg-amber-950 text-amber-300 border border-amber-600/50'
                                  : 'bg-emerald-950 text-emerald-300 border border-emerald-600/50'
                              }`}
                            >
                              {p.paymentType === 'advance' ? 'අත්තිකාරම් (Advance)' : 'වැටුප් (Salary)'}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                              {p.month} • {p.date}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-2.5">
                            {p.paymentType === 'salary' && (
                              <span>මූලික: Rs. {formatLKR(p.basicSalary)}</span>
                            )}
                            {p.epfEmployeeAmount > 0 && (
                              <span className="text-sky-300">
                                EPF: Rs. {formatLKR(p.epfEmployeeAmount + p.epfEmployerAmount)}
                              </span>
                            )}
                            {p.etfEmployerAmount > 0 && (
                              <span className="text-sky-300">
                                ETF: Rs. {formatLKR(p.etfEmployerAmount)}
                              </span>
                            )}
                            {p.advanceDeducted > 0 && (
                              <span className="text-amber-300">
                                Advance අඩු: -Rs. {formatLKR(p.advanceDeducted)}
                              </span>
                            )}
                            <span className="text-slate-300">
                              {p.paymentMethod === 'cheque'
                                ? `🏦 චෙක්පත් (${p.bankName} #${p.chequeNumber})`
                                : p.cashSource === 'bank'
                                ? `🏦 බැංකු මුදල් (${p.bankName})`
                                : '💵 Cashier එකෙන්'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2">
                          <div className="text-right mr-2">
                            <div className="text-[10px] text-slate-400">ගෙවූ මුදල</div>
                            <div className="text-sm font-black font-mono text-emerald-400">
                              Rs. {formatLKR(p.netPay)}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setActivePaySlip(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Pay Slip</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmDeletePayrollId(p.id)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 cursor-pointer"
                            title="ඉවත් කරන්න"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {confirmDeletePayrollId === p.id && (
                        <div className="bg-rose-950/60 border border-rose-500/50 rounded-lg p-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-rose-200">
                            මෙම {p.slipNumber} ගෙවීම සහ අදාළ වියදම්/බැංකු සටහන් ඉවත් කරන්නද?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleConfirmDeletePayroll(p.id)}
                              className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                            >
                              ඔව්, ඉවත් කරන්න
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePayrollId(null)}
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                            >
                              නැත
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean Footer */}
        <div className="p-3 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>ලියාපදිංචි සේවකයින්: {employees.length} • ගෙවීම් වාර්තා: {payrolls.length}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors cursor-pointer"
          >
            වසන්න (Close)
          </button>
        </div>
      </div>

      {/* ================= PAY SLIP PRINT PREVIEW MODAL (XP-80T 80mm & A4) ================= */}
      {activePaySlip && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border-2 border-sky-500/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
            {/* Modal Controls (Hidden on Print) */}
            <div className="p-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-sky-400" />
                <span className="text-xs sm:text-sm font-bold text-white">
                  Pay Slip මුද්‍රණය ({activePaySlip.slipNumber})
                </span>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setPreviewMode('80mm')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewMode === '80mm'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  XP-80T (80mm)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('a4')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewMode === 'a4'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Normal A4
                </button>
              </div>

              <button
                type="button"
                onClick={() => setActivePaySlip(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Print Action Buttons */}
            <div className="px-3 py-2.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-center gap-2 no-print">
              <button
                type="button"
                onClick={() => triggerPaySlipPrint('80mm')}
                disabled={isPrinting}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>XP-80T Printer (80mm Print)</span>
              </button>

              {(isWebSerialSupported() || isWebUsbSupported()) && (
                <button
                  type="button"
                  onClick={handleDirectUsbPaySlipPrint}
                  className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <Usb className="w-4 h-4" />
                  <span>XP-80T Direct USB</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => triggerPaySlipPrint('a4')}
                disabled={isPrinting}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Normal A4 Print</span>
              </button>
            </div>

            {/* Printable Pay Slip Canvas */}
            <div className="flex-1 overflow-y-auto p-4 bg-slate-800/70 flex justify-center">
              <div
                id="payslip-print-area"
                className={`bg-white text-black shadow-xl ${
                  previewMode === '80mm'
                    ? 'w-[76mm] p-3 text-[11px] rounded-md'
                    : 'w-full max-w-[190mm] p-6 text-[12.5px] rounded-lg border border-slate-300'
                }`}
              >
                {/* Store Header */}
                <div className="text-center border-b-2 border-black pb-2 mb-2.5">
                  <div
                    className={`font-black tracking-wide ${
                      previewMode === '80mm' ? 'text-sm' : 'text-lg'
                    }`}
                  >
                    {storeSettings.storeNameSinhala || storeSettings.storeName}
                  </div>
                  {storeSettings.storeName &&
                    storeSettings.storeNameSinhala &&
                    storeSettings.storeName !== storeSettings.storeNameSinhala && (
                      <div className="font-bold text-[11px] uppercase">
                        {storeSettings.storeName}
                      </div>
                    )}
                  {(storeSettings.address || storeSettings.city) && (
                    <div className="text-[10px] text-slate-700">
                      {[storeSettings.address, storeSettings.city].filter(Boolean).join(', ')}
                    </div>
                  )}
                  {storeSettings.phone && (
                    <div className="text-[10px] font-mono">TEL: {storeSettings.phone}</div>
                  )}
                  <div
                    className={`mt-1.5 inline-block px-3 py-0.5 border border-black font-extrabold uppercase ${
                      previewMode === '80mm' ? 'text-[11px]' : 'text-xs'
                    }`}
                  >
                    {activePaySlip.paymentType === 'advance'
                      ? 'වැටුප් අත්තිකාරම් පත්‍රිකාව / SALARY ADVANCE SLIP'
                      : 'වැටුප් පත්‍රිකාව / EMPLOYEE PAY SLIP'}
                  </div>
                </div>

                {/* Slip & Employee Meta */}
                <div
                  className={`grid gap-1 border-b border-dashed border-black pb-2 mb-2.5 ${
                    previewMode === '80mm' ? 'grid-cols-1 text-[10.5px]' : 'grid-cols-2 text-xs'
                  }`}
                >
                  <div>
                    <strong>Slip No:</strong>{' '}
                    <span className="font-mono">{activePaySlip.slipNumber}</span>
                  </div>
                  <div>
                    <strong>මාසය (Month):</strong>{' '}
                    <span className="font-mono">{activePaySlip.month}</span>
                  </div>
                  <div>
                    <strong>දිනය (Date):</strong>{' '}
                    <span className="font-mono">
                      {activePaySlip.date} {activePaySlip.time}
                    </span>
                  </div>
                  <div>
                    <strong>සේවකයා (Employee):</strong> {activePaySlip.employeeName}
                  </div>
                  <div>
                    <strong>තනතුර (Role):</strong> {activePaySlip.employeeRole.toUpperCase()}
                  </div>
                  {activePaySlip.epfNumber && (
                    <div>
                      <strong>EPF අංකය:</strong>{' '}
                      <span className="font-mono">{activePaySlip.epfNumber}</span>
                    </div>
                  )}
                </div>

                {/* Earnings & Deductions Table */}
                {activePaySlip.paymentType === 'salary' ? (
                  <div className="space-y-2 mb-2.5">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-black text-left">
                          <th className="py-1 font-bold">විස්තරය (Description)</th>
                          <th className="py-1 text-right font-bold">මුදල (Rs.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        <tr>
                          <td className="py-1">මූලික වැටුප (Basic Salary)</td>
                          <td className="py-1 text-right font-mono">
                            {formatLKR(activePaySlip.basicSalary)}
                          </td>
                        </tr>
                        {activePaySlip.allowances > 0 && (
                          <tr>
                            <td className="py-1">දීමනා (Allowances)</td>
                            <td className="py-1 text-right font-mono">
                              {formatLKR(activePaySlip.allowances)}
                            </td>
                          </tr>
                        )}
                        {activePaySlip.overtimePay > 0 && (
                          <tr>
                            <td className="py-1">අතිකාල ගෙවීම් (Overtime)</td>
                            <td className="py-1 text-right font-mono">
                              {formatLKR(activePaySlip.overtimePay)}
                            </td>
                          </tr>
                        )}
                        <tr className="font-bold border-t border-black bg-slate-100">
                          <td className="py-1">මුළු ඉපැයීම් (Gross Pay)</td>
                          <td className="py-1 text-right font-mono">
                            {formatLKR(activePaySlip.grossPay)}
                          </td>
                        </tr>

                        {/* Deductions */}
                        {activePaySlip.epfEmployeeAmount > 0 && (
                          <tr>
                            <td className="py-1">
                              සේවක EPF අඩුකිරීම ({activePaySlip.epfEmployeePercent}%)
                            </td>
                            <td className="py-1 text-right font-mono">
                              -{formatLKR(activePaySlip.epfEmployeeAmount)}
                            </td>
                          </tr>
                        )}
                        {activePaySlip.advanceDeducted > 0 && (
                          <tr>
                            <td className="py-1">ලබාගත් අත්තිකාරම් අඩුකිරීම (Advance)</td>
                            <td className="py-1 text-right font-mono">
                              -{formatLKR(activePaySlip.advanceDeducted)}
                            </td>
                          </tr>
                        )}
                        {activePaySlip.otherDeductions > 0 && (
                          <tr>
                            <td className="py-1">වෙනත් අඩුකිරීම් (Other Deductions)</td>
                            <td className="py-1 text-right font-mono">
                              -{formatLKR(activePaySlip.otherDeductions)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="border-b border-dashed border-black pb-2 mb-2.5">
                    <div className="flex justify-between font-bold">
                      <span>අත්තිකාරම් මුදල (Advance Amount):</span>
                      <span className="font-mono">Rs. {formatLKR(activePaySlip.grossPay)}</span>
                    </div>
                    {activePaySlip.epfEmployeeAmount > 0 && (
                      <div className="flex justify-between text-[11px] mt-1">
                        <span>සේවක EPF ({activePaySlip.epfEmployeePercent}%):</span>
                        <span className="font-mono">
                          -Rs. {formatLKR(activePaySlip.epfEmployeeAmount)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Net Pay Total Box */}
                <div className="border-2 border-black p-2 mb-2.5 flex items-center justify-between font-black bg-slate-100">
                  <span className={previewMode === '80mm' ? 'text-xs' : 'text-sm'}>
                    ගෙවූ ශුද්ධ මුදල (NET PAID):
                  </span>
                  <span className={`font-mono ${previewMode === '80mm' ? 'text-sm' : 'text-base'}`}>
                    Rs. {formatLKR(activePaySlip.netPay)}
                  </span>
                </div>

                {/* Employer Contributions Box (EPF 12% & ETF 3%) */}
                {(activePaySlip.epfEmployerAmount > 0 || activePaySlip.etfEmployerAmount > 0) && (
                  <div className="border border-black p-2 mb-2.5 text-[10.5px] space-y-0.5">
                    <div className="font-bold border-b border-slate-400 pb-0.5 mb-1">
                      ආයතනික දායකත්වය (Employer EPF / ETF Contributions)
                    </div>
                    {activePaySlip.epfEmployerAmount > 0 && (
                      <div className="flex justify-between">
                        <span>ආයතන EPF ({activePaySlip.epfEmployerPercent}%):</span>
                        <span className="font-mono font-bold">
                          Rs. {formatLKR(activePaySlip.epfEmployerAmount)}
                        </span>
                      </div>
                    )}
                    {activePaySlip.etfEmployerAmount > 0 && (
                      <div className="flex justify-between">
                        <span>ආයතන ETF ({activePaySlip.etfEmployerPercent}%):</span>
                        <span className="font-mono font-bold">
                          Rs. {formatLKR(activePaySlip.etfEmployerAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-dashed border-slate-400 pt-0.5 font-bold">
                      <span>මුළු EPF (සේවක + ආයතන):</span>
                      <span className="font-mono">
                        Rs.{' '}
                        {formatLKR(
                          activePaySlip.epfEmployeeAmount + activePaySlip.epfEmployerAmount
                        )}
                      </span>
                    </div>
                  </div>
                )}

                {/* Payment Method Info */}
                <div className="text-[10.5px] border-b border-dashed border-black pb-2 mb-4 space-y-0.5">
                  <div>
                    <strong>ගෙවීම් ක්‍රමය:</strong>{' '}
                    {activePaySlip.paymentMethod === 'cheque'
                      ? `චෙක්පත් (${activePaySlip.bankName || ''} - අංකය: ${activePaySlip.chequeNumber || ''})`
                      : activePaySlip.cashSource === 'bank'
                      ? `මුදල් - බැංකුවෙන් (${activePaySlip.bankName || ''})`
                      : 'මුදල් - Cashier එකෙන්'}
                  </div>
                  {activePaySlip.notes && (
                    <div>
                      <strong>සටහන්:</strong> {activePaySlip.notes}
                    </div>
                  )}
                </div>

                {/* Signatures */}
                <div
                  className={`grid grid-cols-2 gap-4 pt-4 text-center ${
                    previewMode === '80mm' ? 'text-[10px]' : 'text-xs'
                  }`}
                >
                  <div>
                    <div className="border-t border-black pt-1">සේවක අත්සන (Employee)</div>
                  </div>
                  <div>
                    <div className="border-t border-black pt-1">අනුමැතිය (Authorized)</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
