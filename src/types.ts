export type ItemCategory =
  | 'Meat & Poultry'
  | 'Rice & Grains'
  | 'Spices & Curry'
  | 'Provisions & Dhal'
  | 'Dry Fish & Sea'
  | 'Snacks & Nuts'
  | 'Groceries & Other'
  | 'Hardware & Tools'
  | 'Building Materials'
  | 'Plumbing & PVC'
  | 'Electrical & Lighting'
  | 'Paints & Coatings'
  | 'Timber & Roofing'
  | 'Fasteners & Fittings'
  | (string & {});

export type ItemUnit =
  | 'kg'
  | 'g'
  | 'L'
  | 'ml'
  | 'packet'
  | 'bottle'
  | 'pcs'
  | 'm'
  | 'ft'
  | 'inch'
  | 'cm'
  | 'mm'
  | 'sqft'
  | 'roll'
  | 'bag'
  | 'tin'
  | 'box'
  | 'sheet'
  | 'bar'
  | 'pair'
  | 'set'
  | 'tube'
  | 'coil'
  | (string & {});

export interface ItemBatch {
  id: string;
  batchName: string; // e.g. "පැරණි තොගය" (Old Stock) | "නව තොගය" (New Stock)
  createdAt: string;
  buyingPrice: number; // ගැනුම් මිල (LKR)
  sellingPrice: number; // විකුණුම් මිල / සිල්ලර මිල (LKR)
  wholesalePrice?: number; // තොග මිල (LKR)
  quantity: number; // මෙම කාණ්ඩයේ ඉතිරි තොග ප්‍රමාණය
  freeQuantity?: number; // නොමිලේ ලැබුණු ප්‍රමාණය
  maxDiscountAmount?: number;
  maxDiscountPercent?: number;
}

export interface WholesalePriceTier {
  id: string;
  minQty: number;
  unitPrice: number;
}

export interface Item {
  id: string;
  itemNumber?: number; // Sequential stock item number: 1, 2, 3...
  barcode: string; // 8-digit base code e.g. "20260901"
  nameSinhala: string;
  nameEnglish: string;
  category: ItemCategory;
  unit: ItemUnit;
  netWeightVolume?: string; // e.g., "400g", "1L", "750ml", "100g", "250ml", "500g"
  isWeighed: boolean; // True for items sold by weight (kg/g)
  buyingPrice: number; // LKR
  sellingPrice: number; // LKR per kg or per unit
  wholesaleEnabled?: boolean; // තොග විකුණුම් ලැයිස්තුවට එකතු කළ භාණ්ඩයක්ද
  wholesalePrice?: number; // තොග මිල (LKR per kg or per unit)
  wholesaleTiers?: WholesalePriceTier[]; // ප්‍රමාණය අනුව වෙනස් වන තොග මිල ගණන්
  batches?: ItemBatch[]; // පැරණි හා නව තොග කාණ්ඩ (Old & New Stock Batches)
  maxDiscountAmount?: number; // වට්ටම් ලබාදිය යුතු මුදල (LKR)
  maxDiscountPercent?: number; // වට්ටම් ප්‍රතිශතය (%)
  stockQuantity: number; // current stock
  freeQuantity?: number; // නොමිලේ ලැබුණු ප්‍රමාණය (Free issue / bonus quantity received currently in stock)
  totalFreeReceived?: number; // මුළු නොමිලේ ලැබුණු ඓතිහාසික ප්‍රමාණය
  minStockAlert: number;
  onlineAvailable?: boolean; // Whether item is visible in Online Store when store opts in (defaults to true)
  imageUrl?: string; // Product thumbnail URL or compressed data URL for visual POS Model 2
  storePhone?: string; // Owning store partition phone for strict cross-store item isolation
  updatedAt: string;
}

export interface CartItem {
  item: Item;
  quantity: number; // e.g. 1.250 for 1.250 kg or 2 for 2 packets
  weightGrams?: number;
  netWeightVolume?: string;
  unitPrice: number;
  discount: number; // LKR discount on this item
  discountPercent?: number; // % applied to this item
  total: number;
  scannedBarcode?: string;
  freeQuantityApplied?: number; // Units served from free issue (Cost = 0, 100% profit)
  batchId?: string; // අදාළ තොග කාණ්ඩයේ හැඳුනුම් අංකය
  batchName?: string; // "පැරණි තොගය" | "නව තොගය" | "තොග මිල"
  costPrice?: number; // ලාභ ගණනය සඳහා තෝරාගත් තොගයේ නිවැරදි ගැනුම් මිල
  isWholesale?: boolean; // තොග මිලෙන් අලෙවි කරන්නේ නම්
}

export type PaymentMethod = 'cash' | 'card' | 'credit' | 'online' | 'cheque';

export type StaffRole = 'admin' | 'cashier' | 'manager' | 'staff';

export interface Employee {
  id: string;
  name: string;
  phone: string;
  role: StaffRole;
  pin: string; // 4-8 digit/text PIN or password
  isActive: boolean;
  basicSalary?: number;
  epfNumber?: string;
  createdAt: string;
  notes?: string;
}

export interface StoreSettings {
  storeName: string;
  storeNameSinhala: string;
  tagline: string;
  address: string;
  city?: string;
  phone: string;
  whatsapp: string;
  logoUrl: string;
  receiptFooter: string;
  currencySymbol: string;
  printerWidth: '80mm' | '58mm';
  taxRate: number;
  defaultDiscount: number;
  cashierName: string;
  ownerName?: string;
  loginUsername?: string;
  usernameUpdatedAt?: string;
  displayPhone?: string;
  storePassword?: string;
  adminPin?: string;
  passwordHash?: string;
  passwordUpdatedAt?: string;
  passwordCustomChanged?: boolean;
  autoLockOnSettingsExit?: boolean;
  paymentNoticeDismissedUntil?: string; // YYYY-MM-DD - Next month due date
  paymentNoticeDismissedAt?: string;
  deviceTerminalCode?: string; // e.g. D1, D2, D3 for multi-device invoice numbering
  enableOnlineStore?: boolean; // Controls publishing items to public Online Store (active by default unless explicitly set to false)
  onlineStoreUpdatedAt?: string; // Monotonic ISO timestamp for last Online Store opt-in/opt-out change
  enableWholesaleTab?: boolean; // Developer Master Admin විසින් තොග කළමනාකරණයේ "තොග විකුණුම්" ටැබය පෙන්වීමට අවසර දී ඇත්ද
  wholesaleTabUpdatedAt?: string; // Monotonic ISO timestamp for wholesale tab toggle
  paymentQrUrl?: string; // Uploaded LankaQR / Bank QR image URL for receiving customer payments
  bankName?: string; // Shop bank name for Online Store QR / transfers
  bankAccountNumber?: string; // Shop bank account number
  bankAccountName?: string; // Shop bank account holder name
  bankBranch?: string; // Shop bank branch name
  bankDetailsUpdatedAt?: string;
  storeDetailsUpdatedAt?: string;
  acceptsCardPayments?: boolean;
  acceptsQrPayments?: boolean;
  deliveryRates?: DeliveryRatesConfig;
}

export type DeliveryVehicleType = 'motorcycle' | 'threewheeler' | 'lorry' | 'courier';

export interface DeliveryVehicleRate {
  enabled: boolean;
  firstKmRate: number;
  additionalKmRate: number;
}

export interface DeliveryRatesConfig {
  motorcycle: DeliveryVehicleRate;
  threewheeler: DeliveryVehicleRate;
  lorry: DeliveryVehicleRate;
  courier?: DeliveryVehicleRate;
  updatedAt?: string;
}

export interface CreditCustomer {
  id: string;
  phone: string;
  name: string;
  address: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  invoiceNumber: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  createdAt?: string;
  deviceId?: string; // Persistent ID of device that issued this bill
  terminalCode?: string; // Terminal code (e.g. D1, D2, D3)
  items: CartItem[];
  subtotal: number;
  discountTotal: number;
  discountPercent: number;
  taxTotal: number;
  grandTotal: number;
  totalCost: number; // For profit calculation
  profit: number;
  paymentMethod: PaymentMethod;
  cashTendered: number;
  changeDue: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string; // Address for credit customer
  paymentReference?: string; // Reference / Slip No. for LankaQR or Online payments
  previousCreditBalance?: number; // Unpaid credit before this bill
  totalCreditAfterBill?: number; // Total unpaid credit including this bill
  isCreditSettled?: boolean; // True if this credit bill has been paid off
  settledAt?: string;
  settledAmount?: number;
  settlementMethod?: PaymentMethod;
  settlementReceiptNumber?: string;
  cashierName: string;
  notes?: string;
  storePhone?: string; // Strictly isolated phone number of the store
  storeSettings: StoreSettings;
}

export interface DeletedBill extends Bill {
  deletedAt: string; // ISO date-time string when the bill was deleted
  deletedReason?: string; // e.g. "manual_delete", "corrupt_data", "test_bill"
  stockRestored?: boolean; // Whether inventory stock was replenished upon deletion
}

export interface CreditSettlement {
  id: string;
  receiptNumber: string; // e.g. RCP-20260908-0001
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  billId?: string;
  invoiceNumber?: string; // If settling a specific bill
  previousCreditBalance: number;
  amountPaid: number;
  remainingBalance: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  storeSettings: StoreSettings;
  settledBillIds?: string[];
}

export interface BarcodeParseResult {
  rawBarcode: string;
  baseBarcode: string;
  isWeighedScaleBarcode: boolean;
  weightGrams?: number;
  weightKg?: number;
  matchedItem?: Item;
  matchedByItemNumber?: boolean;
}

export interface RestockBatchItem {
  id: string;
  isNewItem: boolean;
  item: Item;
  quantityToAdd: number;
  freeQuantityToAdd?: number; // නොමිලේ ලැබෙන ප්‍රමාණය (100% ලාභය)
  buyingPrice: number;
  sellingPrice: number;
  wholesalePrice?: number; // තොග මිල
  maxDiscountAmount?: number;
  maxDiscountPercent?: number;
  scannedCode?: string;
}

export interface Supplier {
  id: string;
  name: string; // ආයතනයේ / සැපයුම්කරුගේ නම
  contactPerson?: string; // සම්බන්ධීකාරක / නියෝජිත
  phone: string; // දුරකථන අංකය
  whatsapp?: string; // WhatsApp අංකය
  address?: string; // ලිපිනය / නගරය
  categories?: string; // සපයන භාණ්ඩ වර්ග
  outstandingBalance?: number; // ආයතනයට ගෙවීමට ඇති ණය / මුදල (LKR)
  bankAccountDetails?: string; // බැංකු ගිණුම් විස්තර
  notes?: string; // විශේෂ සටහන්
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'විදුලි හා ජල බිල්පත්' // Electricity & Water
  | 'ප්‍රවාහන හා ඉන්ධන' // Transport & Fuel
  | 'සේවක වැටුප් හා දීමනා' // Staff salaries & allowances
  | 'වෙළඳසැල් කුලී' // Rent
  | 'නඩත්තු හා අලුත්වැඩියා' // Maintenance & Repairs
  | 'ආහාර හා තේ පැන්' // Meals & Refreshments
  | 'දුරකථන හා අන්තර්ජාල' // Phone & Internet
  | 'වෙළඳසැල් බඩු/ඇසුරුම්' // Packing materials
  | 'ආදායම් බදු ගෙවීම' // Income Tax Payment
  | 'වෙනත් වියදම්'; // Other

export interface ExpenseRecord {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  category: ExpenseCategory | string;
  amount: number;
  paymentMethod: PaymentMethod;
  cashSource?: 'cashier' | 'bank';
  bankName?: string;
  cardDetails?: string;
  chequeNumber?: string;
  linkedBankTxId?: string;
  linkedPayrollId?: string;
  recipient?: string; // කාටද ගෙව්වේ / Receiver
  notes?: string;
  recordedBy?: string;
  createdAt: string;
}

export type BankTransactionType = 'deposit' | 'withdrawal' | 'transfer' | 'cheque';

export interface BankTransactionRecord {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  bankName: string; // BOC, People's, Commercial, Sampath, HNB etc.
  toBankName?: string; // For inter-bank transfers
  chequeAction?: 'deposit' | 'issue'; // For cheque deposits vs cheque issues
  paymentSource?: 'card' | 'cheque' | 'manual';
  linkedExpenseId?: string;
  accountNumber?: string;
  accountName?: string;
  type: BankTransactionType; // deposit, withdrawal, transfer, cheque
  amount: number;
  reference?: string; // චෙක්පත් / රිසිට්පත් අංකය
  notes?: string;
  recordedBy?: string;
  createdAt: string;
}

export interface CustomBankRecord {
  id: string;
  name: string;
  short: string;
  accountNumber?: string;
  createdAt: string;
}

export interface HeldBill {
  id: string;
  heldAt: string; // Formatted time/date string
  heldTimestamp: number;
  cart: CartItem[];
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  billingPriceType?: 'retail' | 'wholesale';
  discountType?: 'percent' | 'fixed';
  discountPercent?: number;
  discountFixed?: number;
  cashTendered?: string;
  subtotal: number;
  grandTotal: number;
  itemCount: number;
  notes?: string;
}

export interface DraftCartData {
  cart: CartItem[];
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  billingPriceType?: 'retail' | 'wholesale';
  discountType?: 'percent' | 'fixed';
  discountPercent?: number;
  discountFixed?: number;
  cashTendered?: string;
  updatedAt: number;
}

export interface SupplierPaymentRecord {
  id: string;
  voucherNumber: string; // e.g. SUP-20261112-0001
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  supplierId?: string;
  supplierName: string;
  supplierPhone?: string;
  supplierAddress?: string;
  billNumber?: string; // Supplier invoice / bill number reference
  previousBalance: number;
  amountPaid: number;
  remainingBalance: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName: string;
  storeSettings: StoreSettings;
}

export type PayrollPaymentType = 'salary' | 'advance';

export interface PayrollPaymentRecord {
  id: string;
  slipNumber: string; // e.g. PAY-20261119-001
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  month: string; // YYYY-MM
  employeeId: string;
  employeeName: string;
  employeeRole: StaffRole;
  employeePhone?: string;
  epfNumber?: string;
  paymentType: PayrollPaymentType;
  basicSalary: number;
  allowances: number;
  overtimePay: number;
  epfEmployeePercent: number; // default 8
  epfEmployeeAmount: number;
  epfEmployerPercent: number; // default 12
  epfEmployerAmount: number;
  etfEmployerPercent: number; // default 3
  etfEmployerAmount: number;
  advanceDeducted: number;
  otherDeductions: number;
  grossPay: number;
  netPay: number; // Actual cash/cheque disbursed now
  paymentMethod: 'cash' | 'cheque';
  cashSource?: 'cashier' | 'bank';
  bankName?: string;
  chequeNumber?: string;
  linkedExpenseId?: string;
  linkedBankTxId?: string;
  notes?: string;
  recordedBy?: string;
  createdAt: string;
}

export type OnlineOrderStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';

export type OnlineOrderPaymentMethod = 'cash_on_delivery' | 'pickup_cash' | 'card' | 'qr';

export interface OnlineOrderItem {
  itemId: string;
  barcode?: string;
  nameSinhala: string;
  nameEnglish?: string;
  unit: ItemUnit | string;
  isWeighed?: boolean;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OnlineOrder {
  id: string;
  orderNumber: string; // e.g. ORD-20261128-0001
  storePhone: string;
  storePhoneDisplay?: string;
  storeName: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  fulfillmentMethod: 'delivery' | 'pickup';
  paymentMethod: OnlineOrderPaymentMethod;
  paymentStatus?: 'paid' | 'pending';
  paymentReference?: string;
  cardLast4?: string;
  cardBrand?: string;
  notes?: string;
  items: OnlineOrderItem[];
  itemsSubtotal?: number;
  deliveryFee?: number;
  deliveryVehicle?: DeliveryVehicleType;
  deliveryDistanceKm?: number;
  deliveryWeightKg?: number;
  totalAmount: number;
  status: OnlineOrderStatus;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  createdAt: string;
  updatedAt: string;
  convertedBillId?: string;
  stockDeducted?: boolean;
  billPrintedAt?: string;
  confirmedByDeviceId?: string;
  confirmedBySessionId?: string;
}

export interface OnlineCatalogStore {
  storePhone: string;
  storeName: string;
  storeNameSinhala: string;
  address: string;
  city?: string;
  displayPhone: string;
  whatsapp?: string;
  logoUrl?: string;
  tagline?: string;
  itemCount: number;
  totalStockQuantity?: number;
  totalItemTypes?: number;
  enableOnlineStore?: boolean;
  enableWholesaleTab?: boolean;
  isOnline?: boolean;
  lastSyncedAt?: string;
  paymentQrUrl?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  bankBranch?: string;
  bankDetailsUpdatedAt?: string;
  storeDetailsUpdatedAt?: string;
  acceptsCardPayments?: boolean;
  acceptsQrPayments?: boolean;
  deliveryRates?: DeliveryRatesConfig;
}

export interface OnlineCatalogProduct {
  id: string;
  storePhone: string;
  storeName: string;
  storeNameSinhala: string;
  storeLogoUrl?: string;
  storeAddress?: string;
  storePhoneDisplay?: string;
  barcode: string;
  nameSinhala: string;
  nameEnglish: string;
  category: ItemCategory | string;
  unit: ItemUnit | string;
  netWeightVolume?: string;
  isWeighed: boolean;
  sellingPrice: number;
  wholesalePrice?: number;
  wholesaleEnabled?: boolean;
  wholesaleTiers?: WholesalePriceTier[];
  stockQuantity: number;
  actualStockQuantity?: number;
  reservedPendingQuantity?: number;
  imageUrl?: string;
}

