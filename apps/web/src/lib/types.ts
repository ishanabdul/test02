/** Response shapes of the Phase 3 API (apps/api). */
import type { Permission } from "@redbelt/shared";

export interface Me {
  user: { id: string; email: string; fullName: string; mustChangePassword: boolean };
  csrfToken: string;
  branchScope: "all" | string[];
  permissions: { permission: Permission; branches: "all" | string[] }[];
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  addressLine: string | null;
  city: string | null;
  region: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  currency: string;
  openedOn: string | null;
  isActive: boolean;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  employeeId: string;
  branchId: string;
  position: string;
  isManager: boolean;
  startDate: string | null;
  endDate: string | null;
  endReason: string | null;
  isCurrent: boolean;
  version: number;
}

export interface StaffRow extends Assignment {
  employee: { id: string; employeeNo: string; fullName: string; status: string };
}

export interface Employee {
  id: string;
  employeeNo: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: "active" | "inactive";
  joinedOn: string | null;
  leftOn: string | null;
  version: number;
  assignments: Assignment[];
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  status: "active" | "disabled";
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  employeeId: string | null;
  version: number;
  createdAt: string;
}

export interface RoleAssignment {
  id: string;
  userId: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  branchId: string | null;
  scope: "organisation" | "branch";
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  isActive: boolean;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  isActive: boolean;
  version: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorUserId: string | null;
  actor: { id: string; fullName: string; email: string } | null;
  branchId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Overview {
  branches: { active: number; inactive: number };
  /** null = caller cannot read staff at any active branch. */
  currentStaff: number | null;
  activeBranches: {
    id: string;
    code: string;
    name: string;
    city: string | null;
    staff: { count: number; managers: { employeeId: string; fullName: string }[] } | null;
  }[];
}

export interface GuardianInfo {
  id: string;
  fullName: string;
  phone: string;
  altPhone: string | null;
  email: string | null;
  address: string | null;
  preferredChannel: "phone" | "whatsapp" | "email" | null;
  whatsappOptIn: boolean;
  version: number;
}

export interface GuardianLink {
  id: string;
  studentId: string;
  guardianId: string;
  relationship: string;
  isPrimary: boolean;
  isBilling: boolean;
  isEmergency: boolean;
  canPickup: boolean;
  endedAt: string | null;
  endReason: string | null;
  version: number;
  guardian: GuardianInfo;
}

export interface EmergencyContact {
  id: string;
  studentId: string;
  name: string;
  relationship: string;
  phone: string;
  isActive: boolean;
  version: number;
}

export interface Student {
  id: string;
  studentNo: string;
  firstName: string;
  lastName: string;
  fullName: string;
  dateOfBirth: string | null;
  gender: "female" | "male" | null;
  nationality: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  registeredBranchId: string;
  status: "active" | "withdrawn";
  consent: { guardianId: string; recordedAt: string } | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentRow extends Student {
  primaryGuardian: { id: string; fullName: string; phone: string } | null;
}

export interface StudentDetail extends Student {
  guardians: GuardianLink[];
  emergencyContacts: EmergencyContact[];
  statusHistory: { status: string; reason: string | null; at: string }[];
  canReadMedical: boolean;
}

export interface Medical {
  studentId: string;
  conditions: string | null;
  allergies: string | null;
  medication: string | null;
  notes: string | null;
  version: number;
  updatedAt: string | null;
}

export interface DuplicateMatch {
  id: string;
  studentNo: string;
  fullName: string;
  dateOfBirth: string | null;
  registeredBranchId: string;
  status: string;
}

export interface Level {
  id: string;
  activityId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  version: number;
}

export interface Activity {
  id: string;
  name: string;
  isActive: boolean;
  version: number;
  levels: Level[];
}

export interface AgeGroup {
  id: string;
  name: string;
  minAge: number | null;
  maxAge: number | null;
  isActive: boolean;
  version: number;
}

export interface Programme {
  id: string;
  branchId: string;
  activityId: string;
  levelId: string | null;
  ageGroupId: string | null;
  name: string;
  description: string | null;
  isActive: boolean;
  version: number;
}

export interface RankAward {
  id: string;
  studentId: string;
  activityId: string;
  activityName: string;
  levelId: string;
  levelName: string;
  levelSortOrder: number;
  awardedOn: string;
  branchId: string;
  notes: string | null;
  recordedAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface Facility {
  id: string;
  branchId: string;
  name: string;
  kind: string | null;
  capacity: number | null;
  isActive: boolean;
  version: number;
}

export interface ClassCoach {
  employeeId: string;
  fullName: string;
  role: "lead" | "assistant";
}

export interface ClassSchedule {
  id: string;
  weekday: number;
  startTime: string;
  endTime: string;
  validFrom: string;
  validTo: string | null;
  endReason: string | null;
  version: number;
}

export interface ClassInfo {
  id: string;
  branchId: string;
  programmeId: string;
  programmeName: string;
  name: string;
  facilityId: string | null;
  facilityName: string | null;
  capacity: number;
  isActive: boolean;
  version: number;
  coaches: ClassCoach[];
  schedules: ClassSchedule[];
  upcomingSessions?: number;
}

export interface ClassSessionInfo {
  id: string;
  branchId: string;
  classId: string;
  className: string;
  programmeName: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  status: "scheduled" | "held" | "cancelled";
  cancelReason: string | null;
  facilityId: string | null;
  facilityName: string | null;
  rescheduledFromId: string | null;
  version: number;
  coaches: ClassCoach[];
}

/** A schedule clash returned with 409 SCHEDULE_CONFLICT. */
export interface Clash {
  date: string;
  startTime?: string;
  endTime?: string;
  reasons: string[];
}

export interface ClassMembership {
  id: string;
  classId: string;
  className?: string;
  enrolmentId: string;
  studentId: string;
  joinedOn: string;
  leftOn: string | null;
  leftReason: string | null;
  version: number;
}

export interface EnrolmentInfo {
  id: string;
  branchId: string;
  studentId: string;
  programmeId: string;
  programmeName?: string;
  status: "active" | "ended";
  startDate: string;
  endDate: string | null;
  endReason: string | null;
  version: number;
  classes: ClassMembership[];
  waiting: { id: string; classId: string; className: string }[];
}

export interface Roster {
  classId: string;
  capacity: number;
  placesTaken: number;
  placesLeft: number;
  members: (ClassMembership & { studentName: string; studentNo: string })[];
  waiting: {
    id: string;
    position: number;
    enrolmentId: string;
    studentId: string;
    studentName: string;
    studentNo: string;
    notes: string | null;
    since: string;
  }[];
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  studentId: string;
  status: AttendanceStatus;
  isMakeup: boolean;
  note: string | null;
  recordedAt: string;
  version: number;
  changes: {
    kind: "edit" | "correction";
    oldStatus: string;
    newStatus: string;
    reason: string | null;
    changedAt: string;
  }[];
}

export interface Register {
  session: {
    id: string;
    classId: string;
    className: string;
    branchId: string;
    date: string;
    startTime: string;
    endTime: string;
    status: "scheduled" | "held" | "cancelled";
    cancelReason: string | null;
  };
  rows: {
    studentId: string;
    studentName: string;
    studentNo: string;
    isMakeup: boolean;
    record: AttendanceRecord | null;
  }[];
  rules: {
    canMark: boolean;
    opensOn: string;
    editWindowOpen: boolean;
    canCorrect: boolean;
    canAddMakeup: boolean;
  };
}

export interface MembershipPlan {
  id: string;
  branchId: string | null;
  programmeId: string | null;
  programmeName: string | null;
  name: string;
  durationMonths: number;
  /** Classes included in the period; null = unlimited. */
  classCount: number | null;
  /** Decimal strings, never JS numbers. */
  price: string;
  registrationFee: string;
  currency: string;
  isActive: boolean;
  version: number;
}

export type MembershipState = "upcoming" | "current" | "paused" | "ended" | "cancelled";

export interface MembershipInfo {
  id: string;
  branchId: string;
  studentId: string;
  enrolmentId: string;
  planId: string;
  planName: string;
  durationMonths: number;
  classCount: number | null;
  /** Classes attended (present or late) within its dates. */
  classesUsed?: number;
  price: string;
  registrationFee: string;
  currency: string;
  startDate: string;
  endDate: string;
  status: "active" | "paused" | "cancelled";
  state: MembershipState;
  pausedFrom: string | null;
  cancelledOn: string | null;
  cancelReason: string | null;
  renewedFromId: string | null;
  renewedById: string | null;
  version: number;
  events?: {
    id: string;
    kind: string;
    from: string | null;
    to: string | null;
    reason: string | null;
    at: string;
  }[];
  studentName?: string;
  studentNo?: string;
}

export interface Dashboard {
  students: { active: number; newLast30Days: number } | null;
  today: { sessions: number; cancelled: number; registersTaken: number } | null;
  attendance7Days: { present: number; late: number; absent: number; excused: number } | null;
  memberships: {
    current: number;
    paused: number;
    endingSoon: {
      id: string;
      studentId: string;
      studentName: string;
      planName: string;
      branchId: string;
      endDate: string;
    }[];
  } | null;
  money: { currency: string; invoicedThisMonth: string; receivedThisMonth: string; owedNow: string }[] | null;
}

// ---- Finance (Phase 5). Amounts are decimal strings, never JS numbers. ----

export type InvoiceState = "unpaid" | "part_paid" | "overdue" | "paid" | "void";
export type PaymentMethod = "cash" | "card" | "bank_transfer" | "cheque";

export interface FinanceSettings {
  vatRegistered: boolean;
  vatRate: string;
  pricesIncludeVat: boolean;
  taxRegistrationNo: string | null;
  invoiceDueDays: number;
  maxDiscountPercent: string;
  version: number;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense";
  systemKey: string | null;
  isActive: boolean;
  version: number;
}

export interface InvoiceSummary {
  id: string;
  branchId: string;
  number: string;
  studentId: string;
  membershipId: string | null;
  issueDate: string;
  dueDate: string;
  currency: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  total: string;
  isTaxInvoice: boolean;
  status: "issued" | "void";
  paid: string;
  balance: string;
  state: InvoiceState;
  version: number;
  studentName?: string;
  studentNo?: string;
}

export interface InvoiceDetail extends InvoiceSummary {
  branchName: string;
  studentName: string;
  studentNo: string;
  note: string | null;
  discountReason: string | null;
  taxRegistrationNo: string | null;
  voidReason: string | null;
  lines: {
    position: number;
    kind: string;
    description: string;
    quantity: number;
    unitPrice: string;
    discount: string;
    netAmount: string;
    taxRate: string;
    taxAmount: string;
    total: string;
  }[];
  payments: { paymentId: string; receiptNo: string; method: PaymentMethod; amount: string; on: string }[];
}

export interface PaymentInfo {
  id: string;
  branchId: string;
  receiptNo: string;
  studentId: string;
  receivedOn: string;
  amount: string;
  currency: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  createdAt: string;
  applied?: string;
  refunded?: string;
  refundable?: string;
  credit?: string;
  allocations?: { invoiceId: string; invoiceNumber: string; amount: string }[];
  studentName?: string;
  studentNo?: string;
}

export interface RefundInfo {
  id: string;
  branchId: string;
  refundNo: string;
  paymentId: string;
  receiptNo: string;
  studentId: string;
  amount: string;
  currency: string;
  method: PaymentMethod;
  reason: string;
  status: "requested" | "approved" | "rejected";
  requestedBy: string;
  requestedByName: string | null;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidOn: string | null;
  version: number;
}

export interface StudentAccount {
  totals: { currency: string; owed: string; credit: string }[];
  invoices: InvoiceSummary[];
  payments: PaymentInfo[];
  refunds: RefundInfo[];
}

export interface ExpenseInfo {
  id: string;
  branchId: string;
  expenseNo: string;
  spentOn: string;
  accountId: string;
  accountName: string;
  amount: string;
  currency: string;
  method: PaymentMethod;
  supplier: string | null;
  description: string;
  status: "recorded" | "void";
  voidReason: string | null;
  version: number;
}

// ---- Staff pay, leave and payroll (Phase 6). Amounts are decimal strings. ----

export type PayKind = "monthly" | "hourly" | "per_class";

export interface PayRate {
  id: string;
  employeeId: string;
  kind: PayKind;
  amount: string;
  currency: string;
  startsOn: string;
  endsOn: string | null;
  note: string | null;
  version: number;
}

export type LeaveKind = "annual" | "sick" | "unpaid" | "other";

export interface LeaveInfo {
  id: string;
  branchId: string;
  employeeId: string;
  employeeName: string | null;
  employeeNo: string | null;
  kind: LeaveKind;
  startsOn: string;
  endsOn: string;
  days: number;
  reason: string | null;
  status: "requested" | "approved" | "rejected" | "cancelled";
  requestedBy: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  version: number;
}

export type PayrollStatus = "draft" | "in_review" | "approved" | "finalised" | "paid" | "cancelled";

export interface PayrollLineInfo {
  id: string;
  branchId: string;
  employeeId: string;
  kind: "salary" | "per_class" | "hourly" | "unpaid_leave" | "allowance" | "deduction" | "adjustment";
  description: string;
  quantity: string;
  rate: string;
  amount: string;
  auto: boolean;
}

export interface PayrollRunSummary {
  id: string;
  month: string;
  currency: string;
  status: PayrollStatus;
  net: string;
  people: number;
  version: number;
}

export interface PayrollRunDetail {
  id: string;
  month: string;
  currency: string;
  status: PayrollStatus;
  submittedBy: string | null;
  approvedBy: string | null;
  paidOn: string | null;
  paidMethod: string | null;
  returnedReason: string | null;
  version: number;
  net: string;
  warnings: string[];
  branchTotals: { branchId: string; total: string }[];
  employees: {
    employeeId: string;
    fullName: string;
    employeeNo: string;
    earnings: string;
    deductions: string;
    net: string;
    lines: PayrollLineInfo[];
  }[];
}

export interface Payslip {
  run: { id: string; month: string; currency: string; status: PayrollStatus; paidOn: string | null };
  employee: { id: string; fullName: string; employeeNo: string };
  branches: { id: string; name: string }[];
  lines: PayrollLineInfo[];
  earnings: string;
  deductions: string;
  net: string;
  final: boolean;
}

export interface Booking {
  id: string;
  branchId: string;
  facilityId: string;
  facilityName: string | null;
  startsAt: string;
  endsAt: string;
  kind: "internal" | "external";
  title: string;
  customerName: string | null;
  customerPhone: string | null;
  employeeId: string | null;
  employeeName: string | null;
  price: string;
  currency: string;
  status: "booked" | "cancelled";
  cancelReason: string | null;
  note: string | null;
  version: number;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  unit: string;
  salePrice: string | null;
  currency: string;
  reorderLevel: number;
  isActive: boolean;
  version: number;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  version: number;
}

export interface StockRow {
  branchId: string;
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  onHand: number;
  value: string;
  averageCost: string;
  currency: string;
  reorderLevel: number;
  low: boolean;
}

export interface StockMove {
  id: string;
  branchId: string;
  itemId: string;
  itemName: string | null;
  sku: string | null;
  kind: "receipt" | "sale" | "issue" | "adjustment" | "transfer_out" | "transfer_in";
  quantity: number;
  unitCost: string;
  value: string;
  currency: string;
  reference: string | null;
  reason: string | null;
  movedOn: string;
  createdAt: string;
}

export interface MessageEntry {
  id: string;
  branchId: string;
  studentId: string | null;
  studentName: string | null;
  guardianId: string | null;
  channel: "whatsapp" | "email";
  template: string;
  templateLabel: string;
  recipient: string | null;
  body: string;
  status: "simulated" | "sent" | "failed" | "skipped";
  skipReason: string | null;
  provider: string;
  createdAt: string;
}

export interface PaymentLink {
  id: string;
  branchId: string;
  studentId: string;
  invoiceId: string;
  invoiceNumber?: string;
  amount: string;
  currency: string;
  provider: string;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  paymentId: string | null;
  failureReason: string | null;
  testMode: boolean;
  checkoutPath: string | null;
  createdAt: string;
  version: number;
}

export interface ImportBatch {
  id: string;
  kind: string;
  fileName: string;
  status: "validated" | "committed" | "rolled_back" | "discarded";
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  createdCount: number | null;
  uploadedBy: string;
  committedBy: string | null;
  committedAt: string | null;
  rolledBackAt: string | null;
  rollbackReason: string | null;
  createdAt: string;
  version: number;
}

export interface ImportRowInfo {
  id: string;
  rowNumber: number;
  raw: Record<string, string>;
  data: {
    firstName: string;
    lastName: string;
    branchName: string;
    dateOfBirth: string | null;
    guardian: { name: string; phone: string } | null;
  } | null;
  status: "valid" | "error" | "duplicate";
  messages: { level: "error" | "warning"; field: string; text: string }[];
  studentId: string | null;
  guardianReused: boolean;
}

export interface ImportDetail extends ImportBatch {
  fourEyes: boolean;
  createdByBranch: { branchId: string; branchName: string; students: number }[];
  rows: ImportRowInfo[];
}
