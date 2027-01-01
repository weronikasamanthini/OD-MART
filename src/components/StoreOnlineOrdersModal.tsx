import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingBag,
  X,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Phone,
  MapPin,
  Clock,
  Receipt,
  Truck,
  Store,
  ArrowLeft,
  Printer,
  CreditCard,
  QrCode,
  Banknote,
  Share2,
  MessageSquare,
  Loader2,
  Download,
  Copy,
  Check,
} from 'lucide-react';
import { OnlineOrder, OnlineOrderStatus, Item, Bill, StoreSettings, CartItem, PaymentMethod } from '../types';
import { ThermalReceipt } from './ThermalReceipt';
import { useLanguage } from '../context/LanguageContext';
import {
  loadOnlineOrders,
  saveOnlineOrders,
  loadItems,
  saveItems,
  loadBills,
  appendBill,
  generateInvoiceNumber,
  getSriLankaDateTime,
  getCurrentUser,
  getActiveStorePhone,
  getEffectiveStorePhone,
  isItemBelongingToStore,
  withSuppressedStorageSync,
  compactBillStoreSettings,
} from '../utils/storage';
import { getDeviceId, getSessionInstanceId } from '../utils/deviceHelper';
import {
  fetchStoreOnlineOrders,
  isOrderHandledLocally,
  markOrderHandledLocally,
  updateOnlineOrderStatusOnServer,
  saveBillInstantly,
  toggleStoreOnlineStoreOnServer,
} from '../utils/syncService';
import { formatLKR } from '../utils/barcodeDecoder';
import { getDeliveryVehicleLabel } from '../utils/deliveryRates';
import {
  generateBillReceiptJpg,
  shareJpgViaWhatsApp,
  triggerJpgDownload,
} from '../utils/receiptImage';
import { generateBillShareMessage } from '../utils/bluetoothPrinter';
import { buildOnlineStoreQrUrl } from '../utils/onlineOrderUrl';

interface StoreOnlineOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStorePhone?: string;
  storeSettings: StoreSettings;
  storeItems?: Item[];
  billsCount?: number;
  onUpdateStoreSettings: (updated: StoreSettings) => void;
  onDataUpdated?: () => void;
  onBackToPos?: () => void;
  initialPrintOrderId?: string | null;
  onClearInitialPrintOrderId?: () => void;
}

const getLocalStatusRank = (st?: OnlineOrderStatus): number => {
  if (st === 'completed' || st === 'cancelled') return 2;
  if (st === 'confirmed') return 1;
  return 0;
};

export const StoreOnlineOrdersModal: React.FC<StoreOnlineOrdersModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  storeSettings,
  storeItems,
  billsCount,
  onUpdateStoreSettings,
  onDataUpdated,
  onBackToPos,
  initialPrintOrderId,
  onClearInitialPrintOrderId,
}) => {
  const storePhone = activeStorePhone || getActiveStorePhone();
  const { language } = useLanguage();
  const billLang: 'si' | 'en' = language === 'en' ? 'en' : 'si';
  const currentDeviceId = getDeviceId();
  const currentSessionId = getSessionInstanceId();
  const [orders, setOrders] = useState<OnlineOrder[]>(() => loadOnlineOrders(storePhone));
  const [statusFilter, setStatusFilter] = useState<'all' | OnlineOrderStatus>('all');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState<{ bill: Bill; autoPrint: boolean } | null>(null);
  const [confirmShareOrder, setConfirmShareOrder] = useState<{
    order: OnlineOrder;
    bill: Bill;
    phone: string;
  } | null>(null);
  const [cancelShareOrder, setCancelShareOrder] = useState<{
    order: OnlineOrder;
    phone: string;
    reason: string;
    message: string;
    edited: boolean;
  } | null>(null);
  const [cancelCopied, setCancelCopied] = useState(false);
  const [sharingOrderId, setSharingOrderId] = useState<string | null>(null);

  const optimisticOrdersRef = useRef<Map<string, OnlineOrder>>(new Map());
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deferredSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showTimedFeedback = (msg: string, durationMs = 3200) => {
    setFeedback(msg);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), durationMs);
  };

  const applyOptimisticOverlay = (list: OnlineOrder[]): OnlineOrder[] => {
    if (optimisticOrdersRef.current.size === 0) return list;
    return list.map((o) => {
      const opt = optimisticOrdersRef.current.get(o.id);
      if (!opt) return o;
      // Only keep optimistic copy if its status rank >= incoming list item rank
      if (getLocalStatusRank(opt.status) >= getLocalStatusRank(o.status)) {
        return { ...o, ...opt };
      }
      optimisticOrdersRef.current.delete(o.id);
      return o;
    });
  };

  const broadcastInstantOrderUpdate = (order: OnlineOrder) => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('sahanya_online_orders_bc');
        bc.postMessage({ type: 'order_updated', order, phone: storePhone });
        bc.close();
      }
    } catch {}
  };

  const loadFromServer = async () => {
    setLoading(true);
    try {
      const serverOrders = await fetchStoreOnlineOrders(storePhone);
      setOrders(applyOptimisticOverlay(serverOrders));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setOrders(applyOptimisticOverlay(loadOnlineOrders(storePhone)));
      loadFromServer();
    }
  }, [isOpen, storePhone]);

  useEffect(() => {
    const syncHandler = (ev?: Event) => {
      const detail = (ev as CustomEvent | undefined)?.detail;
      if (
        detail?.orders &&
        Array.isArray(detail.orders) &&
        (!detail.phone || getEffectiveStorePhone(detail.phone) === getEffectiveStorePhone(storePhone))
      ) {
        setOrders(applyOptimisticOverlay(detail.orders));
        return;
      }
      setOrders(applyOptimisticOverlay(loadOnlineOrders(storePhone)));
    };
    window.addEventListener('sahanya_online_orders_updated', syncHandler);
    window.addEventListener('sahanya_data_synced', syncHandler);
    window.addEventListener('sahanya_new_online_order_arrived', syncHandler);
    window.addEventListener('sahanya_store_phone_changed', syncHandler);
    window.addEventListener('storage', syncHandler);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sahanya_online_orders_bc');
        bc.onmessage = (ev) => {
          const msg = ev?.data;
          if (!msg || !msg.type) return;
          if (msg.phone && getEffectiveStorePhone(msg.phone) !== getEffectiveStorePhone(storePhone)) {
            return;
          }
          if (msg.type === 'order_updated' && msg.order && msg.order.id) {
            if (msg.order.status && msg.order.status !== 'pending') {
              markOrderHandledLocally(msg.order.id);
            }
            setOrders((prev) => {
              const exists = prev.some((o) => o.id === msg.order.id);
              const next = exists
                ? prev.map((o) =>
                    o.id === msg.order.id && getLocalStatusRank(msg.order.status) >= getLocalStatusRank(o.status)
                      ? { ...o, ...msg.order }
                      : o
                  )
                : [msg.order, ...prev];
              return applyOptimisticOverlay(next);
            });
          } else if (msg.type === 'orders_placed') {
            setOrders(applyOptimisticOverlay(loadOnlineOrders(storePhone)));
          }
        };
      } catch {}
    }

    return () => {
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      window.removeEventListener('sahanya_online_orders_updated', syncHandler);
      window.removeEventListener('sahanya_data_synced', syncHandler);
      window.removeEventListener('sahanya_new_online_order_arrived', syncHandler);
      window.removeEventListener('sahanya_store_phone_changed', syncHandler);
      window.removeEventListener('storage', syncHandler);
    };
  }, [storePhone]);

  const mapOrderPaymentToPosMethod = (order: OnlineOrder): PaymentMethod => {
    if (order.paymentMethod === 'card') return 'card';
    if (order.paymentMethod === 'qr') return 'online';
    return 'cash';
  };

  const buildPrintableBillFromOrder = (order: OnlineOrder): Bill => {
    if (order.convertedBillId) {
      const existingBills = loadBills(storePhone);
      const found = existingBills.find((b) => b.id === order.convertedBillId);
      if (found) return found;
    }

    const validPropItems = Array.isArray(storeItems)
      ? storeItems.filter((it) => isItemBelongingToStore(it, storePhone))
      : [];
    const currentItems = validPropItems.length > 0 ? validPropItems : loadItems(storePhone);
    const user = getCurrentUser();
    let totalCost = 0;
    const billItems: CartItem[] = order.items.map((oi) => {
      const inv = currentItems.find(
        (it) => it.id === oi.itemId || (oi.barcode && it.barcode === oi.barcode)
      );
      const unitCost = inv ? Number(inv.buyingPrice) || 0 : 0;
      totalCost += unitCost * oi.quantity;
      const itemObj: Item = inv || {
        id: oi.itemId,
        barcode: oi.barcode || '',
        nameSinhala: oi.nameSinhala,
        nameEnglish: oi.nameEnglish || '',
        category: 'Groceries & Other',
        unit: (oi.unit as any) || 'pcs',
        isWeighed: Boolean(oi.isWeighed),
        buyingPrice: 0,
        sellingPrice: oi.unitPrice,
        stockQuantity: 0,
        minStockAlert: 5,
        updatedAt: order.updatedAt || new Date().toISOString(),
      };
      return {
        item: itemObj,
        quantity: oi.quantity,
        unitPrice: oi.unitPrice,
        discount: 0,
        total: oi.lineTotal,
        costPrice: unitCost,
      };
    });

    if ((order.deliveryFee || 0) > 0) {
      const delFee = Number(order.deliveryFee) || 0;
      const vehSi = getDeliveryVehicleLabel(order.deliveryVehicle, 'si');
      const vehEn = getDeliveryVehicleLabel(order.deliveryVehicle, 'en');
      const unitTag =
        order.deliveryVehicle === 'courier' && order.deliveryWeightKg
          ? ` (${order.deliveryWeightKg} kg)`
          : order.deliveryDistanceKm
          ? ` (${order.deliveryDistanceKm} km)`
          : '';
      billItems.push({
        item: {
          id: `delivery-${order.id}`,
          barcode: '',
          nameSinhala: `ප්‍රවාහන ගාස්තුව - ${vehSi}${unitTag}`,
          nameEnglish: `Delivery Charge - ${vehEn}${unitTag}`,
          category: 'Groceries & Other',
          unit: 'pcs',
          isWeighed: false,
          buyingPrice: 0,
          sellingPrice: delFee,
          stockQuantity: 1,
          minStockAlert: 0,
          updatedAt: order.updatedAt || new Date().toISOString(),
        },
        quantity: 1,
        unitPrice: delFee,
        discount: 0,
        total: delFee,
        costPrice: 0,
      });
    }

    const refParts = [
      `Online ${order.orderNumber}`,
      order.cardBrand || order.cardLast4
        ? `${order.cardBrand || 'Card'} ****${order.cardLast4 || ''}`
        : '',
      order.paymentReference ? `Ref:${order.paymentReference}` : '',
    ].filter(Boolean);

    return {
      id: order.convertedBillId || `online-preview-${order.id}`,
      invoiceNumber: order.orderNumber,
      date: order.date,
      time: order.time,
      createdAt: order.createdAt,
      items: billItems,
      subtotal: order.totalAmount,
      discountTotal: 0,
      discountPercent: 0,
      taxTotal: 0,
      grandTotal: order.totalAmount,
      totalCost: Math.round(totalCost * 100) / 100,
      profit: Math.max(0, Math.round((order.totalAmount - totalCost) * 100) / 100),
      paymentMethod: mapOrderPaymentToPosMethod(order),
      cashTendered: order.totalAmount,
      changeDue: 0,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerAddress: order.customerAddress,
      cashierName: user.name || storeSettings.cashierName || 'Online Order',
      notes: refParts.join(' | '),
      storePhone,
      storeSettings: { ...storeSettings, phone: storePhone },
    };
  };

  useEffect(() => {
    if (!isOpen || !initialPrintOrderId || printingReceipt) return;
    const target = orders.find((o) => o.id === initialPrintOrderId);
    if (target) {
      onClearInitialPrintOrderId?.();
      void handlePrintOrderBill(target);
    }
  }, [isOpen, initialPrintOrderId, orders, printingReceipt]);

  if (!isOpen) return null;

  const isOnlineEnabled = storeSettings.enableOnlineStore !== false;

  const handleToggleOnline = async () => {
    const next = !isOnlineEnabled;
    const updatedSettings: StoreSettings = {
      ...storeSettings,
      enableOnlineStore: next,
      onlineStoreUpdatedAt: new Date().toISOString(),
    };
    onUpdateStoreSettings(updatedSettings);
    const res = await toggleStoreOnlineStoreOnServer(next, storePhone, updatedSettings);
    if (!res.success) {
      setFeedback('⚠️ සර්වර් වෙත යාවත්කාලීන කිරීම අසාර්ථක විය.');
      setTimeout(() => setFeedback(null), 3500);
      return;
    }
    setFeedback(null);
  };

  const applyLocalStockAdjustment = (order: OnlineOrder, mode: 'deduct' | 'restore'): Item[] => {
    const currentItems = loadItems(storePhone);
    const sign = mode === 'deduct' ? -1 : 1;
    const updatedList = currentItems.map((invItem) => {
      const matchedLines = order.items.filter(
        (oi) => oi.itemId === invItem.id || (oi.barcode && oi.barcode === invItem.barcode)
      );
      if (matchedLines.length === 0) return invItem;
      const deltaQty = matchedLines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
      if (deltaQty <= 0) return invItem;

      let nextBatches = invItem.batches;
      if (Array.isArray(invItem.batches) && invItem.batches.length > 0) {
        if (mode === 'deduct') {
          let remaining = deltaQty;
          nextBatches = invItem.batches.map((b) => {
            if (remaining <= 0) return b;
            const availPaid = Math.max(0, Number(b.quantity) || 0);
            const takePaid = Math.min(availPaid, remaining);
            remaining -= takePaid;
            const availFree = Math.max(0, Number(b.freeQuantity) || 0);
            const takeFree = remaining > 0 ? Math.min(availFree, remaining) : 0;
            remaining -= takeFree;
            return {
              ...b,
              quantity: Math.round((availPaid - takePaid) * 1000) / 1000,
              freeQuantity: Math.round((availFree - takeFree) * 1000) / 1000,
            };
          });
        } else {
          nextBatches = invItem.batches.map((b, idx) =>
            idx === 0
              ? { ...b, quantity: Math.round(((Number(b.quantity) || 0) + deltaQty) * 1000) / 1000 }
              : b
          );
        }
      }

      const nextStock = Math.max(
        0,
        Math.round(((Number(invItem.stockQuantity) || 0) + sign * deltaQty) * 1000) / 1000
      );
      return {
        ...invItem,
        stockQuantity: nextStock,
        ...(nextBatches ? { batches: nextBatches } : {}),
        updatedAt: new Date().toISOString(),
      };
    });
    withSuppressedStorageSync(() => {
      saveItems(updatedList, storePhone);
    });
    return updatedList;
  };

  const scheduleParentRefresh = () => {
    if (!onDataUpdated) return;
    if (deferredSyncTimerRef.current) clearTimeout(deferredSyncTimerRef.current);
    deferredSyncTimerRef.current = setTimeout(() => {
      onDataUpdated();
    }, 60);
  };

  const commitOptimisticOrderImmediate = (
    updatedOrder: OnlineOrder,
    afterPaintPersist?: () => void
  ) => {
    if (updatedOrder.status !== 'pending') {
      markOrderHandledLocally(updatedOrder.id);
    }
    optimisticOrdersRef.current.set(updatedOrder.id, updatedOrder);
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === updatedOrder.id);
      const next = exists
        ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
        : [updatedOrder, ...prev];
      return next;
    });
    broadcastInstantOrderUpdate(updatedOrder);

    // Defer heavy localStorage LZString compression & App refresh until after instant UI paint + network dispatch
    setTimeout(() => {
      withSuppressedStorageSync(() => {
        if (afterPaintPersist) afterPaintPersist();
        const curList = loadOnlineOrders(storePhone);
        const latestOpt = optimisticOrdersRef.current.get(updatedOrder.id) || updatedOrder;
        const nextList = curList.some((o) => o.id === latestOpt.id)
          ? curList.map((o) => (o.id === latestOpt.id ? latestOpt : o))
          : [latestOpt, ...curList];
        saveOnlineOrders(nextList, storePhone);
      });
      scheduleParentRefresh();
    }, 0);
  };

  const finalizeServerOrderSync = (orderId: string, serverOrder: OnlineOrder | null) => {
    const curOpt = optimisticOrdersRef.current.get(orderId);
    if (serverOrder && (!curOpt || getLocalStatusRank(serverOrder.status) >= getLocalStatusRank(curOpt.status))) {
      if (serverOrder.status !== 'pending') {
        markOrderHandledLocally(serverOrder.id);
      }
      optimisticOrdersRef.current.delete(orderId);
      setOrders((prev) =>
        applyOptimisticOverlay(
          prev.some((o) => o.id === serverOrder.id)
            ? prev.map((o) => (o.id === serverOrder.id ? serverOrder : o))
            : [serverOrder, ...prev]
        )
      );
      broadcastInstantOrderUpdate(serverOrder);
      scheduleParentRefresh();
    }
    // If serverOrder is null (transient network error), keep optimistic status intact; syncService queues it for automatic retry.
  };

  const handlePrintOrderBill = (order: OnlineOrder) => {
    const bill = buildPrintableBillFromOrder(order);
    setPrintingReceipt({ bill, autoPrint: true });

    const needsUpdate = !order.billPrintedAt || order.status === 'pending';
    if (!needsUpdate) return;

    const nowIso = new Date().toISOString();
    const shouldDeduct = !order.stockDeducted;
    const targetStatus: OnlineOrderStatus | undefined =
      order.status === 'pending' ? 'confirmed' : undefined;
    const optimisticOrder: OnlineOrder = {
      ...order,
      status: targetStatus || order.status,
      billPrintedAt: order.billPrintedAt || nowIso,
      stockDeducted: Boolean(order.stockDeducted || shouldDeduct),
      confirmedByDeviceId: order.confirmedByDeviceId || currentDeviceId,
      confirmedBySessionId: order.confirmedBySessionId || currentSessionId,
      updatedAt: nowIso,
    };

    // 1. Fire server API IMMEDIATELY so other devices receive SSE update in ~10ms
    void updateOnlineOrderStatusOnServer(
      order.id,
      targetStatus,
      undefined,
      storePhone,
      { markPrinted: true, billPrintedAt: nowIso }
    ).then((updated) => finalizeServerOrderSync(order.id, updated));

    // 2. 0ms UI update + deferred local storage compression
    commitOptimisticOrderImmediate(optimisticOrder, () => {
      if (shouldDeduct) applyLocalStockAdjustment(order, 'deduct');
    });
    showTimedFeedback(`✓ ${order.orderNumber} බිල්පත ප්‍රින්ට් කර ඇණවුම තහවුරු කරන ලදී!`);
  };

  const handleStatusChange = (order: OnlineOrder, nextStatus: OnlineOrderStatus) => {
    if (nextStatus === 'confirmed' && order.status !== 'pending') return;
    if (nextStatus === 'cancelled' && (order.status === 'completed' || order.status === 'cancelled')) return;

    const nowIso = new Date().toISOString();
    const shouldDeduct = nextStatus === 'confirmed' && !order.stockDeducted;
    const shouldRestore = nextStatus === 'cancelled' && Boolean(order.stockDeducted);
    const nextStockDeducted = shouldDeduct ? true : shouldRestore ? false : Boolean(order.stockDeducted);

    const optimisticOrder: OnlineOrder = {
      ...order,
      status: nextStatus,
      stockDeducted: nextStockDeducted,
      confirmedByDeviceId: order.confirmedByDeviceId || currentDeviceId,
      confirmedBySessionId: order.confirmedBySessionId || currentSessionId,
      updatedAt: nowIso,
    };

    // 1. Fire server API IMMEDIATELY before local LZString compression
    void updateOnlineOrderStatusOnServer(
      order.id,
      nextStatus,
      undefined,
      storePhone
    ).then((updated) => finalizeServerOrderSync(order.id, updated));

    // 2. 0ms UI update + deferred local persistence
    commitOptimisticOrderImmediate(optimisticOrder, () => {
      if (shouldDeduct) applyLocalStockAdjustment(order, 'deduct');
      else if (shouldRestore) applyLocalStockAdjustment(order, 'restore');
    });

    if (nextStatus === 'confirmed') {
      const confirmedBill = buildPrintableBillFromOrder(optimisticOrder);
      setConfirmShareOrder({
        order: optimisticOrder,
        bill: confirmedBill,
        phone: optimisticOrder.customerPhone || '',
      });
      showTimedFeedback(`✓ ${order.orderNumber} ඇණවුම තහවුරු කර ආයතනයේ තොගයෙන් අඩු කෙරිණි!`);
    } else if (nextStatus === 'cancelled') {
      openCancelApologyModal(optimisticOrder);
      showTimedFeedback(
        order.stockDeducted
          ? `✓ ${order.orderNumber} ඇණවුම අවලංගු කර තොගය නැවත එක් කෙරිණි.`
          : `✓ ${order.orderNumber} ඇණවුම අවලංගු කරන ලදී.`
      );
    }
  };

  const formatWhatsAppPhone = (rawPhone: string): string => {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('94') && digits.length >= 11) return digits;
    if (digits.startsWith('0') && digits.length === 10) return `94${digits.slice(1)}`;
    if (digits.length === 9 && digits.startsWith('7')) return `94${digits}`;
    return digits;
  };

  const buildCancelApologyMessage = (order: OnlineOrder, reasonText = ''): string => {
    const isSi = billLang === 'si';
    const storeDisplayName = isSi
      ? storeSettings.storeNameSinhala || storeSettings.storeName || 'OD MART'
      : storeSettings.storeName || storeSettings.storeNameSinhala || 'OD MART';
    const contactPhone = storeSettings.displayPhone || storeSettings.phone || storePhone;
    const customerLabel = String(order.customerName || '').trim();
    const reasonClean = reasonText.trim();
    if (isSi) {
      return [
        customerLabel ? `හිතවත් ${customerLabel},` : 'හිතවත් පාරිභෝගිකයාණෙනි,',
        'කනගාටුයි! ඔබගේ Online ඇණවුම අවලංගු කිරීමට සිදුවීම පිළිබඳව අපගේ බලවත් කනගාටුව ප්‍රකාශ කරමු. 🙏',
        '',
        `වෙළඳසැල: ${storeDisplayName}`,
        `ඇණවුම් අංකය: ${order.orderNumber}`,
        `මුළු මුදල: රු. ${formatLKR(order.totalAmount)}`,
        ...(reasonClean ? [`හේතුව: ${reasonClean}`] : []),
        '',
        'ඇති වූ අපහසුතාවයට අපි සමාව අයදිමු. නැවතත් අප සමඟ ගනුදෙනු කරනු ඇතැයි බලාපොරොත්තු වෙමු!',
        contactPhone ? `විමසීම්: ${contactPhone}` : '',
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n')
        .trim();
    }
    return [
      customerLabel ? `Dear ${customerLabel},` : 'Dear Customer,',
      'We sincerely apologize that your online order had to be cancelled. 🙏',
      '',
      `Store: ${storeDisplayName}`,
      `Order No: ${order.orderNumber}`,
      `Total Amount: Rs. ${formatLKR(order.totalAmount)}`,
      ...(reasonClean ? [`Reason: ${reasonClean}`] : []),
      '',
      'We are sorry for any inconvenience caused and hope to serve you again soon!',
      contactPhone ? `Contact: ${contactPhone}` : '',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n')
      .trim();
  };

  const openCancelApologyModal = (order: OnlineOrder) => {
    setCancelCopied(false);
    setCancelShareOrder({
      order,
      phone: order.customerPhone || '',
      reason: '',
      message: buildCancelApologyMessage(order, ''),
      edited: false,
    });
  };

  const handleSendCancelApologySms = (phone: string, message: string) => {
    const cleanedPhone = phone.trim().replace(/[^\d+]/g, '');
    const encoded = encodeURIComponent(message);
    const smsUri = cleanedPhone ? `sms:${cleanedPhone}?body=${encoded}` : `sms:?body=${encoded}`;
    triggerSmsUri(smsUri);
    showTimedFeedback(
      cleanedPhone
        ? `✓ ${cleanedPhone} වෙත කනගාටුව ප්‍රකාශ කරන SMS පණිවිඩය විවෘත කළා.`
        : '✓ කනගාටුව ප්‍රකාශ කරන SMS පණිවිඩය විවෘත කළා.',
      3500
    );
  };

  const handleCopyCancelMessage = async (message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      setCancelCopied(true);
      showTimedFeedback('✓ කනගාටුව ප්‍රකාශ කරන පණිවිඩය Copy කළා!');
      setTimeout(() => setCancelCopied(false), 2000);
    } catch {
      showTimedFeedback('⚠️ Copy කිරීමට නොහැකි විය.');
    }
  };

  const triggerSmsUri = (uri: string) => {
    const link = document.createElement('a');
    link.href = uri;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSendOrderBillWhatsApp = async (
    order: OnlineOrder,
    billOverride?: Bill,
    phoneOverride?: string
  ) => {
    if (sharingOrderId) return;
    setSharingOrderId(order.id);
    try {
      const bill = billOverride || buildPrintableBillFromOrder(order);
      const billStore: StoreSettings = bill.storeSettings || { ...storeSettings, phone: storePhone };
      const targetPhone = (phoneOverride ?? order.customerPhone ?? '').trim();
      const isSi = billLang === 'si';
      const cur = isSi ? 'රු.' : 'Rs.';
      const storeDisplayName = isSi
        ? billStore.storeNameSinhala || billStore.storeName || 'Store'
        : billStore.storeName || billStore.storeNameSinhala || 'Store';
      const onlineUrl = buildOnlineStoreQrUrl(billStore.displayPhone || billStore.phone || storePhone);
      const caption = isSi
        ? `${storeDisplayName} - ඇණවුම තහවුරු කළා! ✓\nබිල් අංකය: ${bill.invoiceNumber} (${cur} ${formatLKR(bill.grandTotal)})\nOnline ඇණවුම්: ${onlineUrl}`
        : `${storeDisplayName} - Order Confirmed! ✓\nInvoice: ${bill.invoiceNumber} (${cur} ${formatLKR(bill.grandTotal)})\nOnline Order: ${onlineUrl}`;

      const jpgResult = await generateBillReceiptJpg(bill, billStore, billLang);
      const shareRes = await shareJpgViaWhatsApp({
        blob: jpgResult.blob,
        pngBlob: jpgResult.pngBlob,
        filename: jpgResult.filename,
        phone: targetPhone,
        title: caption,
        caption,
      });
      showTimedFeedback(isSi ? shareRes.messageSi : shareRes.messageEn, 4500);
    } catch (err: any) {
      showTimedFeedback(
        `⚠️ WhatsApp JPG බිල්පත සකස් කිරීමට නොහැකි විය: ${err?.message || 'නැවත උත්සාහ කරන්න'}`,
        4500
      );
    } finally {
      setSharingOrderId(null);
    }
  };

  const handleSendOrderBillSms = (
    order: OnlineOrder,
    billOverride?: Bill,
    phoneOverride?: string
  ) => {
    const bill = billOverride || buildPrintableBillFromOrder(order);
    const billStore: StoreSettings = bill.storeSettings || { ...storeSettings, phone: storePhone };
    const targetPhone = (phoneOverride ?? order.customerPhone ?? '').trim();
    const cleanedPhone = targetPhone.replace(/[^\d+]/g, '');
    const isSi = billLang === 'si';
    const header = isSi ? '✅ ඔබගේ ඇණවුම තහවුරු කරන ලදී!\n' : 'Order Confirmed!\n';
    const smsBody = header + generateBillShareMessage(bill, billStore, 'sms', billLang);
    const encoded = encodeURIComponent(smsBody);
    const smsUri = cleanedPhone ? `sms:${cleanedPhone}?body=${encoded}` : `sms:?body=${encoded}`;
    triggerSmsUri(smsUri);
    showTimedFeedback(
      cleanedPhone
        ? `✓ ${cleanedPhone} වෙත SMS බිල්පත විවෘත කළා.`
        : '✓ SMS බිල්පත විවෘත කළා.',
      3500
    );
  };

  const handleDownloadOrderBillJpg = async (order: OnlineOrder, billOverride?: Bill) => {
    if (sharingOrderId) return;
    setSharingOrderId(order.id);
    try {
      const bill = billOverride || buildPrintableBillFromOrder(order);
      const billStore: StoreSettings = bill.storeSettings || { ...storeSettings, phone: storePhone };
      const jpgResult = await generateBillReceiptJpg(bill, billStore, billLang);
      triggerJpgDownload(jpgResult.blob, jpgResult.filename);
      showTimedFeedback(`✓ JPG බිල්පත (${jpgResult.filename}) Download කළා!`);
    } catch (err: any) {
      showTimedFeedback(`⚠️ JPG බිල්පත Download අසාර්ථක විය: ${err?.message || ''}`);
    } finally {
      setSharingOrderId(null);
    }
  };

  const handleCompleteAndCreateBill = (order: OnlineOrder, shouldPrintAfter = false) => {
    if (order.status === 'completed' || order.status === 'cancelled') return;

    const validPropItems = Array.isArray(storeItems)
      ? storeItems.filter((it) => isItemBelongingToStore(it, storePhone))
      : [];
    const currentItems = validPropItems.length > 0 ? validPropItems : loadItems(storePhone);
    const { dateStr, timeStr, isoSL } = getSriLankaDateTime();
    const user = getCurrentUser();

    let totalCost = 0;
    const billItems: CartItem[] = [];
    order.items.forEach((oi) => {
      const inv = currentItems.find(
        (it) => it.id === oi.itemId || (oi.barcode && it.barcode === oi.barcode)
      );
      const unitCost = inv ? Number(inv.buyingPrice) || 0 : 0;
      totalCost += unitCost * oi.quantity;
      const placeholderItem: Item = inv || {
        id: oi.itemId,
        barcode: oi.barcode || '',
        nameSinhala: oi.nameSinhala,
        nameEnglish: oi.nameEnglish || '',
        category: 'Groceries & Other',
        unit: (oi.unit as any) || 'pcs',
        isWeighed: Boolean(oi.isWeighed),
        buyingPrice: 0,
        sellingPrice: oi.unitPrice,
        stockQuantity: 0,
        minStockAlert: 5,
        updatedAt: new Date().toISOString(),
      };
      billItems.push({
        item: placeholderItem,
        quantity: oi.quantity,
        unitPrice: oi.unitPrice,
        discount: 0,
        total: oi.lineTotal,
        costPrice: unitCost,
      });
    });

    if ((order.deliveryFee || 0) > 0) {
      const delFee = Number(order.deliveryFee) || 0;
      const vehSi = getDeliveryVehicleLabel(order.deliveryVehicle, 'si');
      const vehEn = getDeliveryVehicleLabel(order.deliveryVehicle, 'en');
      const unitTag =
        order.deliveryVehicle === 'courier' && order.deliveryWeightKg
          ? ` (${order.deliveryWeightKg} kg)`
          : order.deliveryDistanceKm
          ? ` (${order.deliveryDistanceKm} km)`
          : '';
      billItems.push({
        item: {
          id: `delivery-${order.id}`,
          barcode: '',
          nameSinhala: `ප්‍රවාහන ගාස්තුව - ${vehSi}${unitTag}`,
          nameEnglish: `Delivery Charge - ${vehEn}${unitTag}`,
          category: 'Groceries & Other',
          unit: 'pcs',
          isWeighed: false,
          buyingPrice: 0,
          sellingPrice: delFee,
          stockQuantity: 1,
          minStockAlert: 0,
          updatedAt: new Date().toISOString(),
        },
        quantity: 1,
        unitPrice: delFee,
        discount: 0,
        total: delFee,
        costPrice: 0,
      });
    }

    const billId = `bill-${Date.now()}`;
    const safeBillCount = typeof billsCount === 'number' && billsCount >= 0 ? billsCount : Math.floor((Date.now() % 8999) + 1);
    const invoiceNumber = generateInvoiceNumber(safeBillCount, storePhone, storeSettings.deviceTerminalCode);
    const grandTotal = order.totalAmount;
    const refParts = [
      `Online Order ${order.orderNumber}`,
      order.cardBrand || order.cardLast4
        ? `${order.cardBrand || 'Card'} ****${order.cardLast4 || ''}`
        : '',
      order.paymentReference ? `Ref:${order.paymentReference}` : '',
    ].filter(Boolean);

    const newBill: Bill = {
      id: billId,
      invoiceNumber,
      date: dateStr,
      time: timeStr,
      createdAt: isoSL,
      items: billItems,
      subtotal: grandTotal,
      discountTotal: 0,
      discountPercent: 0,
      taxTotal: 0,
      grandTotal,
      totalCost: Math.round(totalCost * 100) / 100,
      profit: Math.max(0, Math.round((grandTotal - totalCost) * 100) / 100),
      paymentMethod: mapOrderPaymentToPosMethod(order),
      cashTendered: grandTotal,
      changeDue: 0,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerAddress: order.customerAddress,
      cashierName: user.name || storeSettings.cashierName || 'Online Order',
      notes: refParts.join(' | '),
      storePhone,
      storeSettings: compactBillStoreSettings({ ...storeSettings, phone: storePhone }, storePhone),
    };

    const nowIso = new Date().toISOString();
    const shouldDeduct = !order.stockDeducted;
    const optimisticOrder: OnlineOrder = {
      ...order,
      status: 'completed',
      convertedBillId: billId,
      stockDeducted: true,
      confirmedByDeviceId: order.confirmedByDeviceId || currentDeviceId,
      confirmedBySessionId: order.confirmedBySessionId || currentSessionId,
      updatedAt: nowIso,
    };

    // 1. Fire atomic server request IMMEDIATELY before local LZString compression
    void updateOnlineOrderStatusOnServer(
      order.id,
      'completed',
      billId,
      storePhone,
      { completedBill: newBill }
    ).then((updated) => {
      finalizeServerOrderSync(order.id, updated);
      if (!updated) {
        void saveBillInstantly(newBill, undefined, storePhone);
      }
    });

    // 2. 0ms Instant UI update + deferred local storage persistence
    commitOptimisticOrderImmediate(optimisticOrder, () => {
      if (shouldDeduct) applyLocalStockAdjustment(order, 'deduct');
      appendBill(newBill, storePhone);
    });
    showTimedFeedback(`✓ ${order.orderNumber} ඇණවුම සම්පූර්ණ කර බිල්පත (${invoiceNumber}) සුරකින ලදී!`);
    if (shouldPrintAfter) {
      setPrintingReceipt({ bill: newBill, autoPrint: true });
    }
  };

  // Hide orders confirmed/handled from ANY OTHER device or tab/session immediately,
  // and never display a previously accepted/rejected order back as pending.
  const visibleOrders = orders.filter((o) => {
    if (!o) return false;
    if (o.status === 'pending' && isOrderHandledLocally(o.id)) {
      return false;
    }
    if (o.status !== 'pending') {
      if (o.confirmedByDeviceId && o.confirmedByDeviceId !== currentDeviceId) {
        return false;
      }
      if (o.confirmedBySessionId && o.confirmedBySessionId !== currentSessionId) {
        return false;
      }
    }
    return true;
  });

  const pendingCount = visibleOrders.filter((o) => o.status === 'pending' && !isOrderHandledLocally(o.id)).length;
  const filteredOrders =
    statusFilter === 'all'
      ? visibleOrders
      : statusFilter === 'pending'
      ? visibleOrders.filter((o) => o.status === 'pending' && !isOrderHandledLocally(o.id))
      : visibleOrders.filter((o) => o.status === statusFilter);

  const getStatusLabel = (st: OnlineOrderStatus) => {
    switch (st) {
      case 'pending':
        return 'නව ඇණවුම';
      case 'confirmed':
        return 'තහවුරු කළා';
      case 'completed':
        return 'සම්පූර්ණයි';
      case 'cancelled':
        return 'අවලංගුයි';
    }
  };

  const getStatusColor = (st: OnlineOrderStatus) => {
    switch (st) {
      case 'pending':
        return 'text-amber-300';
      case 'confirmed':
        return 'text-sky-300';
      case 'completed':
        return 'text-emerald-300';
      case 'cancelled':
        return 'text-rose-400';
    }
  };

  return (
    <div
      id="store-online-orders-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                ලැබුණු Online ඇණවුම් ({visibleOrders.length})
              </h3>
              <p className="text-xs text-slate-400">
                {storeSettings.storeNameSinhala || storeSettings.storeName} · 📞{' '}
                <span className="font-mono text-emerald-400">{storePhone}</span>
                {pendingCount > 0 ? ` · නව ඇණවුම් ${pendingCount}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Opt-In Toggle Right Inside Orders Inbox */}
            <button
              type="button"
              id="orders-modal-toggle-online-btn"
              onClick={handleToggleOnline}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                isOnlineEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-600'
              }`}
            >
              {isOnlineEnabled ? 'Online විකිණීම: ON' : 'Online විකිණීම: OFF'}
            </button>

            <button
              type="button"
              onClick={loadFromServer}
              disabled={loading}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer disabled:opacity-50"
              title="නැවත පූරණය කරන්න"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              id="online-orders-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-sm transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>ආපසු POS</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="වසන්න"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="px-5 py-2.5 bg-slate-950/60 border-b border-slate-800 flex items-center gap-2 overflow-x-auto">
          {(
            [
              { id: 'all', label: `සියල්ල (${visibleOrders.length})` },
              { id: 'pending', label: `නව ඇණවුම් (${pendingCount})` },
              { id: 'confirmed', label: `තහවුරු කළ (${visibleOrders.filter((o) => o.status === 'confirmed').length})` },
              { id: 'completed', label: `සම්පූර්ණ කළ (${visibleOrders.filter((o) => o.status === 'completed').length})` },
              { id: 'cancelled', label: `අවලංගු (${visibleOrders.filter((o) => o.status === 'cancelled').length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div className="mx-5 mt-3 p-2.5 rounded-lg bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs font-semibold">
            {feedback}
          </div>
        )}

        {/* Orders List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!isOnlineEnabled && (
            <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Store className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-amber-200">
                    ඔබගේ ආයතනය තවම Online Store සඳහා සක්‍රීය කර නැත
                  </div>
                  <p className="text-slate-300 mt-0.5">
                    පාරිභෝගිකයන්ට ඔබේ තොග ලැයිස්තුවෙන් භාණ්ඩ ඇණවුම් කිරීමට ඉහත "Online විකිණීම" බොත්තම ON කරන්න.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleOnline}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold shrink-0 cursor-pointer"
              >
                දැන් ON කරන්න
              </button>
            </div>
          )}

          {filteredOrders.length === 0 ? (
            <div className="py-14 text-center space-y-2 border border-dashed border-slate-800 rounded-xl">
              <ShoppingBag className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">මෙම අංශයේ ඇණවුම් කිසිවක් නැත.</p>
              <p className="text-xs text-slate-500">
                පාරිභෝගිකයෙකු Online Store හරහා ඔබේ ආයතනයෙන් ඇණවුමක් කළ විට එය ස්වයංක්‍රීයව මෙහි ලැබේ.
              </p>
            </div>
          ) : (
            filteredOrders.map((order) => (
              <div
                key={order.id}
                className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3"
              >
                {/* Top Meta Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-emerald-400 text-sm">
                      {order.orderNumber}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {order.date} {order.time}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className={`font-bold ${getStatusColor(order.status)}`}>
                      {getStatusLabel(order.status)}
                    </span>
                    {order.billPrintedAt && (
                      <span className="px-2 py-0.5 rounded bg-indigo-950 border border-indigo-500/40 text-indigo-300 font-semibold text-[11px]">
                        ✓ බිල Print කළා
                      </span>
                    )}
                  </div>
                  <div className="font-mono font-bold text-base text-white tabular-nums">
                    Rs. {formatLKR(order.totalAmount)}
                  </div>
                </div>

                {/* Customer Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300">
                  <div className="space-y-1">
                    <div>
                      පාරිභෝගිකයා: <strong className="text-white">{order.customerName}</strong>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-emerald-400" />
                      <a
                        href={`tel:${order.customerPhone}`}
                        className="font-mono text-sky-300 hover:underline"
                      >
                        {order.customerPhone}
                      </a>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        {order.fulfillmentMethod === 'pickup'
                          ? 'වෙළඳසැලෙන් ලබාගැනීම (Pickup)'
                          : 'ගෙදරටම බෙදාහැරීම (Delivery)'}
                      </span>
                    </div>
                    {order.customerAddress && (
                      <div className="flex items-start gap-1.5 text-slate-400">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span>{order.customerAddress}</span>
                      </div>
                    )}
                    {order.notes && <div className="text-amber-300/90">සටහන: {order.notes}</div>}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {order.paymentMethod === 'card' ? (
                        <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>
                            බැංකු කාඩ් ({order.cardBrand || 'Card'} {order.cardLast4 ? `****${order.cardLast4}` : ''}) ·{' '}
                            {order.paymentStatus === 'paid' ? 'ගෙවා ඇත' : 'පොරොත්තු'}
                          </span>
                        </span>
                      ) : order.paymentMethod === 'qr' ? (
                        <span className="inline-flex items-center gap-1 text-indigo-300 font-semibold">
                          <QrCode className="w-3.5 h-3.5" />
                          <span>
                            QR Scan ගෙවීම · {order.paymentStatus === 'paid' ? 'ගෙවා ඇත' : 'පොරොත්තු'}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-300">
                          <Banknote className="w-3.5 h-3.5 text-emerald-400" />
                          <span>
                            {order.paymentMethod === 'pickup_cash'
                              ? 'වෙළඳසැලෙන් ගැනීමේදී මුදල්'
                              : 'ලැබුණු පසු මුදල් (Cash on Delivery)'}
                          </span>
                        </span>
                      )}
                      {order.paymentReference && (
                        <span className="text-[11px] font-mono text-slate-400">
                          · Ref: {order.paymentReference}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Items List */}
                <div className="bg-slate-900/70 rounded-lg border border-slate-800/80 overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-1.5 px-3">භාණ්ඩය</th>
                        <th className="py-1.5 px-2 text-right">මිල</th>
                        <th className="py-1.5 px-2 text-right">ප්‍රමාණය</th>
                        <th className="py-1.5 px-3 text-right">එකතුව</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {order.items.map((it, idx) => (
                        <tr key={`${order.id}-${it.itemId}-${idx}`}>
                          <td className="py-1.5 px-3 text-slate-200">{it.nameSinhala}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-400">
                            {formatLKR(it.unitPrice)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-200">
                            {it.quantity} {it.unit}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-emerald-300 font-semibold">
                            Rs. {formatLKR(it.lineTotal)}
                          </td>
                        </tr>
                      ))}
                      {(order.deliveryFee || 0) > 0 && (
                        <tr className="bg-amber-950/25">
                          <td className="py-1.5 px-3 text-amber-300 font-semibold">
                            🚚 ප්‍රවාහන ගාස්තුව ({getDeliveryVehicleLabel(order.deliveryVehicle, 'si')}
                            {order.deliveryVehicle === 'courier' && order.deliveryWeightKg
                              ? ` · ${order.deliveryWeightKg} kg`
                              : order.deliveryDistanceKm
                              ? ` · ${order.deliveryDistanceKm} km`
                              : ''}
                            )
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-amber-300/80">
                            {formatLKR(order.deliveryFee || 0)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-amber-300/80">
                            {order.deliveryVehicle === 'courier' && order.deliveryWeightKg
                              ? `${order.deliveryWeightKg} kg`
                              : order.deliveryDistanceKm
                              ? `${order.deliveryDistanceKm} km`
                              : '1'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-amber-300 font-bold">
                            Rs. {formatLKR(order.deliveryFee || 0)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Actions: single-use workflow buttons + persistent WhatsApp/SMS bill copy buttons for confirmed/completed orders */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {order.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(order, 'confirmed')}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition-transform"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>තහවුරු කරන්න</span>
                    </button>
                  )}

                  {(order.status === 'confirmed' || order.status === 'completed') && (
                    <>
                      <button
                        type="button"
                        disabled={sharingOrderId === order.id}
                        onClick={() => void handleSendOrderBillWhatsApp(order)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 active:scale-95 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                        title="පාරිභෝගිකයාට WhatsApp හරහා JPG බිල්පතක් යවන්න"
                      >
                        {sharingOrderId === order.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span>WhatsApp බිල</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSendOrderBillSms(order)}
                        className="px-3 py-1.5 rounded-lg bg-sky-600/90 hover:bg-sky-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                        title="පාරිභෝගිකයාට SMS හරහා බිල්පතේ පිටපතක් යවන්න"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>SMS බිල</span>
                      </button>
                    </>
                  )}

                  {!order.billPrintedAt && order.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => handlePrintOrderBill(order)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>ප්‍රින්ට් කරන්න</span>
                    </button>
                  )}

                  {(order.status === 'pending' || order.status === 'confirmed') && (
                    <button
                      type="button"
                      onClick={() => handleCompleteAndCreateBill(order, false)}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>සම්පූර්ණ කරන්න</span>
                    </button>
                  )}

                  {(order.status === 'pending' || order.status === 'confirmed') && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(order, 'cancelled')}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 active:scale-95 text-rose-300 border border-slate-700 hover:border-rose-500/50 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-transform"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>අවලංගු කරන්න</span>
                    </button>
                  )}

                  {order.status === 'cancelled' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openCancelApologyModal(order)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                        title="අවලංගු කළ ඇණවුම සඳහා WhatsApp කනගාටුවේ පණිවිඩයක් යවන්න"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>WhatsApp (කනගාටුව)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleSendCancelApologySms(
                            order.customerPhone || '',
                            buildCancelApologyMessage(order, '')
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-sky-600/90 hover:bg-sky-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-transform"
                        title="අවලංගු කළ ඇණවුම සඳහා SMS කනගාටුවේ පණිවිඩයක් යවන්න"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>SMS (කනගාටුව)</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Post-confirmation prompt to send bill copy via WhatsApp (JPG+QR) or SMS */}
      {confirmShareOrder && (
        <div
          id="online-order-confirm-share-modal"
          className="fixed inset-0 z-[95] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setConfirmShareOrder(null)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-emerald-500/50 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-emerald-950/60 border-b border-emerald-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">ඇණවුම තහවුරු කළා!</h4>
                  <p className="text-xs text-emerald-200/90">
                    පාරිභෝගිකයාට බිල්පතේ පිටපතක් යවන්න
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmShareOrder(null)}
                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 cursor-pointer"
                title="වසන්න"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">ඇණවුම් අංකය:</span>
                  <span className="font-mono font-bold text-emerald-400">
                    {confirmShareOrder.order.orderNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">පාරිභෝගිකයා:</span>
                  <span className="font-semibold text-white">
                    {confirmShareOrder.order.customerName}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                  <span className="text-slate-400">මුළු මුදල:</span>
                  <span className="font-mono font-bold text-base text-white tabular-nums">
                    Rs. {formatLKR(confirmShareOrder.order.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="confirm-share-phone-input"
                  className="text-xs font-semibold text-slate-300 flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-400" />
                  <span>පාරිභෝගික දුරකථන අංකය</span>
                </label>
                <input
                  id="confirm-share-phone-input"
                  type="tel"
                  value={confirmShareOrder.phone}
                  onChange={(e) =>
                    setConfirmShareOrder((prev) =>
                      prev ? { ...prev, phone: e.target.value } : null
                    )
                  }
                  placeholder="077XXXXXXX"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none text-sm font-mono text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  id="confirm-share-whatsapp-btn"
                  disabled={sharingOrderId === confirmShareOrder.order.id}
                  onClick={() =>
                    void handleSendOrderBillWhatsApp(
                      confirmShareOrder.order,
                      confirmShareOrder.bill,
                      confirmShareOrder.phone
                    )
                  }
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
                >
                  {sharingOrderId === confirmShareOrder.order.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                  <span>WhatsApp JPG + QR</span>
                </button>

                <button
                  type="button"
                  id="confirm-share-sms-btn"
                  onClick={() =>
                    handleSendOrderBillSms(
                      confirmShareOrder.order,
                      confirmShareOrder.bill,
                      confirmShareOrder.phone
                    )
                  }
                  className="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>SMS බිල යවන්න</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sharingOrderId === confirmShareOrder.order.id}
                    onClick={() =>
                      void handleDownloadOrderBillJpg(
                        confirmShareOrder.order,
                        confirmShareOrder.bill
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>JPG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const billToPrint = confirmShareOrder.bill;
                      setConfirmShareOrder(null);
                      setPrintingReceipt({ bill: billToPrint, autoPrint: false });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>බිල බලන්න</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmShareOrder(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  පසුව
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post-cancellation prompt to send apology message via WhatsApp or SMS */}
      {cancelShareOrder && (() => {
        const waPhone = formatWhatsAppPhone(cancelShareOrder.phone);
        const waHref = waPhone
          ? `https://wa.me/${waPhone}?text=${encodeURIComponent(cancelShareOrder.message)}`
          : `https://wa.me/?text=${encodeURIComponent(cancelShareOrder.message)}`;
        const quickReasons = billLang === 'si'
          ? ['තොගය අවසන් වී ඇත', 'බෙදාහැරීමට නොහැක', 'ඔබගේ ඉල්ලීම පරිදි']
          : ['Item out of stock', 'Unable to deliver', 'Customer request'];

        return (
          <div
            id="online-order-cancel-share-modal"
            className="fixed inset-0 z-[95] bg-black/85 flex items-center justify-center p-4"
            onClick={() => setCancelShareOrder(null)}
          >
            <div
              className="w-full max-w-md bg-slate-900 border border-rose-500/50 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-rose-950/60 border-b border-rose-500/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-300 flex items-center justify-center shrink-0">
                    <XCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">ඇණවුම අවලංගු කළා</h4>
                    <p className="text-xs text-rose-200/90">
                      කනගාටුව ප්‍රකාශ කර SMS / WhatsApp පණිවිඩයක් යවන්න
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCancelShareOrder(null)}
                  className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title="වසන්න"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">ඇණවුම් අංකය:</span>
                    <span className="font-mono font-bold text-rose-300">
                      {cancelShareOrder.order.orderNumber}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">පාරිභෝගිකයා:</span>
                    <span className="font-semibold text-white">
                      {cancelShareOrder.order.customerName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">මුළු මුදල:</span>
                    <span className="font-mono font-bold text-sm text-white tabular-nums">
                      Rs. {formatLKR(cancelShareOrder.order.totalAmount)}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="cancel-share-phone-input"
                    className="text-xs font-semibold text-slate-300 flex items-center gap-1.5"
                  >
                    <Phone className="w-3.5 h-3.5 text-rose-400" />
                    <span>පාරිභෝගික දුරකථන අංකය</span>
                  </label>
                  <input
                    id="cancel-share-phone-input"
                    type="tel"
                    value={cancelShareOrder.phone}
                    onChange={(e) =>
                      setCancelShareOrder((prev) =>
                        prev ? { ...prev, phone: e.target.value } : null
                      )
                    }
                    placeholder="077XXXXXXX"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-500 focus:outline-none text-sm font-mono text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-300">
                    හේතුව (විකල්ප):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quickReasons.map((r) => {
                      const active = cancelShareOrder.reason === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() =>
                            setCancelShareOrder((prev) => {
                              if (!prev) return null;
                              const nextReason = prev.reason === r ? '' : r;
                              return {
                                ...prev,
                                reason: nextReason,
                                message: buildCancelApologyMessage(prev.order, nextReason),
                                edited: false,
                              };
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                            active
                              ? 'bg-rose-600 border-rose-400 text-white'
                              : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-rose-400/60'
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="cancel-share-message-input"
                    className="text-xs font-semibold text-slate-300 flex items-center justify-between"
                  >
                    <span>පණිවිඩය</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCancelMessage(cancelShareOrder.message)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      {cancelCopied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copy කළා</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </label>
                  <textarea
                    id="cancel-share-message-input"
                    rows={5}
                    value={cancelShareOrder.message}
                    onChange={(e) =>
                      setCancelShareOrder((prev) =>
                        prev ? { ...prev, message: e.target.value, edited: true } : null
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-500 focus:outline-none text-xs text-slate-100 leading-relaxed resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <a
                    id="cancel-share-whatsapp-btn"
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      showTimedFeedback(
                        waPhone
                          ? `✓ ${cancelShareOrder.phone} වෙත WhatsApp පණිවිඩය විවෘත කළා.`
                          : '✓ WhatsApp පණිවිඩය විවෘත කළා.',
                        3500
                      )
                    }
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>WhatsApp යවන්න</span>
                  </a>

                  <button
                    type="button"
                    id="cancel-share-sms-btn"
                    onClick={() =>
                      handleSendCancelApologySms(
                        cancelShareOrder.phone,
                        cancelShareOrder.message
                      )
                    }
                    className="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>SMS යවන්න</span>
                  </button>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setCancelShareOrder(null)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    පසුව
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Thermal Receipt Print Modal for Received Online Order */}
      {printingReceipt && (
        <div
          id="online-order-print-overlay"
          className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
          onClick={() => setPrintingReceipt(null)}
        >
          <div
            className="w-full max-w-4xl bg-slate-900 border border-slate-700 rounded-2xl p-3 sm:p-5 shadow-2xl max-h-[95vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <ThermalReceipt
              bill={printingReceipt.bill}
              autoPrint={printingReceipt.autoPrint}
              onClose={() => setPrintingReceipt(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
