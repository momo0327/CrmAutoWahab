export type InvoiceCategory = "purchase" | "sale" | "other";
export type InvoiceStatus = "paid" | "partial" | "unpaid" | "overdue";

export type InvoiceItem = {
  description: string;
  reg_number: string | null;
  chassis_number: string | null;
  model_year: string | null;
  mileage: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  vat_rate: number;
};

export type InvoicePayment = { id: string; amount: number; paid_at: string };

export type Invoice = {
  id: string;
  category: InvoiceCategory;
  invoice_number: string;
  counterparty: string;
  address: string | null;
  org_number: string | null;
  customer_number: string | null;
  your_reference: string | null;
  our_reference: string | null;
  invoice_date: string;
  due_date: string;
  late_interest: number | null;
  notes: string | null;
  items: InvoiceItem[];
  subtotal: number;
  vat: number;
  total: number;
  file_path: string | null;
  file_name: string | null;
  updated_at: string;
  invoice_payments: InvoicePayment[];
};

export const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  purchase: "Inköp",
  sale: "Försäljning",
  other: "Övriga fakturor",
};

export const STATUS_LABEL: Record<InvoiceStatus, string> = {
  paid: "Betald",
  partial: "Delbetald",
  unpaid: "Obetald",
  overdue: "Förfallen",
};

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const today = () => new Date().toLocaleDateString("sv-SE");

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export const formatMoney = (n: number) =>
  n
    .toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .replace(/\s/g, " ")
    .replace(/\u2212/g, "-");

/** Accepts Swedish input such as "485 000,50" and "485.000". Returns NaN when invalid. */
export function parseNumber(input: string): number {
  let s = input.replace(/\s/g, "").replace(/\u2212/g, "-");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  s = s.replace(",", ".");
  return s === "" ? NaN : Number(s);
}

export const normalizeReg = (s: string) => s.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Splits pasted text into unique registration numbers; "ABC 123" is kept as one. */
export function parseRegNumbers(text: string): string[] {
  const found: string[] = [];
  for (const chunk of text.toUpperCase().split(/[\n\r,;\t]+/)) {
    const joined = chunk.replace(/(^|\s)([A-ZÅÄÖ]{3})[ -](\d{2}[A-Z0-9])(?=\s|$)/g, "$1$2$3");
    for (const token of joined.split(/\s+/)) {
      const reg = normalizeReg(token);
      if (reg) found.push(reg);
    }
  }
  return [...new Set(found)];
}

export const itemTotal = (i: InvoiceItem) => round2(i.quantity * i.unit_price);

export function calcTotals(items: InvoiceItem[]) {
  const byRate = new Map<number, number>();
  for (const i of items) byRate.set(i.vat_rate, (byRate.get(i.vat_rate) ?? 0) + itemTotal(i));
  const vatRows = [...byRate].map(([rate, base]) => ({
    rate,
    base: round2(base),
    vat: round2((base * rate) / 100),
  }));
  const subtotal = round2(vatRows.reduce((s, r) => s + r.base, 0));
  const vat = round2(vatRows.reduce((s, r) => s + r.vat, 0));
  return { subtotal, vat, total: round2(subtotal + vat), vatRows };
}

export const paidAmount = (inv: Invoice) =>
  round2(inv.invoice_payments.reduce((s, p) => s + p.amount, 0));

export const remainingAmount = (inv: Invoice) => round2(inv.total - paidAmount(inv));

export function invoiceStatus(inv: Invoice, now = today()): InvoiceStatus {
  const remaining = remainingAmount(inv);
  if (inv.total >= 0 ? remaining <= 0 : remaining >= 0) return "paid";
  if (inv.due_date < now) return "overdue";
  return paidAmount(inv) !== 0 ? "partial" : "unpaid";
}

export const invoiceRegs = (inv: Invoice) => [
  ...new Set(inv.items.map((i) => i.reg_number).filter((r): r is string => !!r)),
];

export type VehicleResult = {
  reg: string;
  name: string;
  /** Amounts excluding VAT; null when there is no invoice of that kind. */
  purchase: number | null;
  sale: number | null;
  other: number;
  profit: number | null;
  invoices: Invoice[];
};

export function buildVehicles(invoices: Invoice[]): Map<string, VehicleResult> {
  const vehicles = new Map<string, VehicleResult>();
  for (const inv of invoices) {
    const regs = invoiceRegs(inv);
    for (const reg of regs) {
      let v = vehicles.get(reg);
      if (!v) {
        v = { reg, name: "", purchase: null, sale: null, other: 0, profit: null, invoices: [] };
        vehicles.set(reg, v);
      }
      v.invoices.push(inv);
      // With a single vehicle on the invoice, lines without a reg number (e.g. transport) belong to it.
      const items = inv.items.filter(
        (i) => i.reg_number === reg || (!i.reg_number && regs.length === 1),
      );
      const sum = items.reduce((s, i) => s + itemTotal(i), 0);
      if (inv.category === "purchase") v.purchase = round2((v.purchase ?? 0) + sum);
      else if (inv.category === "sale") v.sale = round2((v.sale ?? 0) + sum);
      else v.other = round2(v.other + sum);
      if (!v.name && inv.category !== "other")
        v.name = items.find((i) => i.reg_number === reg)?.description ?? "";
    }
  }
  for (const v of vehicles.values()) {
    // Fully credited: the purchase or sale was undone.
    if (v.purchase === 0) v.purchase = null;
    if (v.sale === 0) v.sale = null;
    if (v.purchase != null && v.sale != null) v.profit = round2(v.sale - v.purchase - v.other);
  }
  return vehicles;
}

export function nextInvoiceNumber(invoices: Invoice[]): string {
  const numbers = invoices
    .filter((i) => i.category === "sale" && /^\d+$/.test(i.invoice_number))
    .map((i) => Number(i.invoice_number));
  return numbers.length ? String(Math.max(...numbers) + 1) : "";
}
