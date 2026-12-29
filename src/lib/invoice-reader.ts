import type { InvoiceItem } from "@/lib/invoices";
import { addDays, normalizeReg, round2 } from "@/lib/invoices";

/**
 * Reads invoice details from the text inside a PDF. Everything happens in the browser.
 * Anything that is not found, or does not add up, is left out so the form can ask for it.
 */

const OWN_NAME = /auto\s*wahab/i;
const OWN_ORG = "5568378318";

/** A piece of text and where it sits on the page. `line` numbers run through the whole document. */
export type Cell = { text: string; x: number; x2: number; line: number; size: number };

export type ReadInvoice = {
  invoice_number?: string;
  counterparty?: string;
  org_number?: string;
  address?: string;
  customer_number?: string;
  your_reference?: string;
  our_reference?: string;
  invoice_date?: string;
  due_date?: string;
  late_interest?: string;
  notes?: string;
  items: InvoiceItem[];
  /** The total printed on the invoice, used to check the rows. */
  total?: number;
  /** Things the person has to look at. */
  warnings: string[];
};

// ─── Text from the PDF ───────────────────────────────────────────────────────

export async function readInvoicePdf(file: Blob): Promise<ReadInvoice | null> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 });
  try {
    const doc = await task.promise;
    const pages: TextPiece[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      pages.push(items.flatMap((i) => ("str" in i ? [i] : [])));
    }
    const cells = toCells(pages);
    // A scanned page has no text to read.
    return cells.length < 5 ? null : parseInvoice(cells);
  } finally {
    await task.destroy();
  }
}

export type TextPiece = { str: string; transform: number[]; width: number };

/** Joins the small pieces of text in a PDF into words and columns, line by line. */
export function toCells(pages: TextPiece[][]): Cell[] {
  const cells: Cell[] = [];
  let line = 0;
  for (const page of pages) {
    const pieces = page
      .filter((p) => p.str.trim() && Math.abs(p.transform[1]) < 0.01)
      .map((p) => ({
        text: p.str,
        x: p.transform[4],
        x2: p.transform[4] + p.width,
        y: p.transform[5],
        size: Math.abs(p.transform[3]) || 10,
      }))
      .sort((a, b) => b.y - a.y);
    const lines: (typeof pieces)[] = [];
    for (const p of pieces) {
      const current = lines.at(-1);
      if (current && Math.abs(current[0].y - p.y) < Math.min(current[0].size, p.size) * 0.4) current.push(p);
      else lines.push([p]);
    }
    for (const pieceLine of lines) {
      let cell: Cell | null = null;
      for (const p of pieceLine.sort((a, b) => a.x - b.x)) {
        const gap: number = cell ? p.x - cell.x2 : Infinity;
        if (cell && gap < p.size * 0.7) {
          cell.text += (gap > p.size * 0.12 ? " " : "") + p.text;
          cell.x2 = Math.max(cell.x2, p.x2);
        } else {
          cell = { text: p.text, x: p.x, x2: p.x2, line, size: p.size };
          cells.push(cell);
        }
      }
      line++;
    }
    line += 5; // nothing on the next page counts as "just below"
  }
  for (const c of cells) c.text = c.text.replace(/\s+/g, " ").replace(/\u2212/g, "-").trim();
  return cells.filter((c) => c.text);
}

// ─── Values ──────────────────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const ENGLISH_MONTHS: Record<string, number> = { may: 5, oct: 10 };

function toDate(year: number, month: number, day: number): string | undefined {
  const d = new Date(Date.UTC(year < 100 ? 2000 + year : year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return;
  const y = d.getUTCFullYear();
  return y >= 2000 && y < 2100 ? d.toISOString().slice(0, 10) : undefined;
}

export function readDate(text: string): string | undefined {
  let m = /(?<!\d)(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})(?!\d)/.exec(text);
  if (m) return toDate(+m[1], +m[2], +m[3]);
  m = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/.exec(text);
  if (m) return toDate(+m[3], +m[2], +m[1]);
  m = /(?<!\d)(\d{1,2})\.? ([a-zåäö]{3,9})\.? (\d{4})(?!\d)/i.exec(text);
  if (m) {
    const name = m[2].slice(0, 3).toLowerCase();
    const month = MONTHS.indexOf(name) + 1 || ENGLISH_MONTHS[name];
    if (month) return toDate(+m[3], month, +m[1]);
  }
  m = /^(\d{2})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (m) return toDate(+m[1], +m[2], +m[3]);
  m = /^(20\d{2})(\d{2})(\d{2})$/.exec(text.trim());
  if (m) return toDate(+m[1], +m[2], +m[3]);
}

const AMOUNT = String.raw`-?\s?(?:\d{1,3}(?:[ .,'’]\d{3})+|\d+)(?:[.,]\d{2}(?!\d))?-?`;
const WHOLE_AMOUNT = new RegExp(`^(?:SEK|kr|EUR|€)?\\s*(${AMOUNT})\\s*(?::-|,-)?\\s*(?:SEK|kr|EUR|€)?\\.?$`, "i");

function amountValue(raw: string): number {
  const negative = /^\s*-|-$/.test(raw);
  const m = /^(.*?)(?:[.,](\d{2}))?$/.exec(raw.replace(/[-\s'’]/g, ""))!;
  const value = Number(m[1].replace(/[.,]/g, "") + "." + (m[2] ?? "0"));
  return negative ? -value : value;
}

/** Reads a text that is an amount and nothing else, such as "485 000,00 kr" or "12.500:-". */
export function readAmount(text: string): number | undefined {
  const m = WHOLE_AMOUNT.exec(text.trim());
  return m ? amountValue(m[1]) : undefined;
}

/** Every amount with decimals inside a longer text. */
const amountsIn = (text: string) =>
  [...text.matchAll(/(?<![\d.,-])-?(?:\d{1,3}(?:[ .,'’]\d{3})+|\d+)[.,]\d{2}(?![\d%]| ?%)/g)].map((m) => amountValue(m[0]));

function isOrgNumber(digits: string) {
  if (!/^[1-9]\d{9}$/.test(digits)) return false;
  const sum = [...digits].reduce((s, c, i) => {
    const n = Number(c) * (i % 2 ? 1 : 2);
    return s + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

// Words that look like the start of a registration number but are not.
const NOT_REG = /^(?:BOX|SEK|EUR|USD|TEL|FAX|ART|KNR|ORD|REF|DAF|MAN|TGX|TGS|TGA|TGL|TGM|BMW|VIN|SID|NOK|DKK|MOB|INV|LAG|KAP|ISO|DIN|ADR)/;

export function readRegNumbers(text: string): string[] {
  const upper = text.toUpperCase();
  const find = (re: RegExp) =>
    [...new Set([...upper.matchAll(re)].map((m) => normalizeReg(m[1])))];
  const labelled = find(/REG(?:ISTRERINGS)?\.?\s*-?(?:NR|NUMMER|NO)?\.?\s*:?\s*([A-ZÅÄÖ]{3}[ -]?\d{2}[A-Z\d])(?![A-ZÅÄÖ\d])/g);
  const joined = find(/(?<![A-ZÅÄÖ\d-])([A-ZÅÄÖ]{3}\d{2}[A-Z\d])(?![A-ZÅÄÖ\d-])/g).filter((r) => !NOT_REG.test(r));
  const all = [...new Set([...labelled, ...joined])];
  // "ABC 123" could also be a model name, so it only counts when nothing clearer was found.
  return all.length ? all : find(/(?<![A-ZÅÄÖ\d-])([A-ZÅÄÖ]{3}[ -]\d{2}[A-Z\d])(?![A-ZÅÄÖ\d-])/g).filter((r) => !NOT_REG.test(r));
}

// ─── Labels ──────────────────────────────────────────────────────────────────

const LABEL = {
  number: /^(?:kredit)?(?:faktura|invoice)[\s-]*(?:nummer|numer|nr|no|number|#)\b\.?/i,
  date: /^(?:faktura\s*-?datum|invoice date)\b/i,
  anyDate: /^(?:datum|date)\b/i,
  due: /^(?:förfallo\s*-?(?:datum|dag)|förfaller|(?:att )?betalas? senast|att betala senast|sista betalnings(?:dag|datum)|(?:oss )?tillhanda(?: senast)?|due date|payment due)\b/i,
  terms: /^(?:betalnings\s*-?villkor|payment terms)\b/i,
  customer: /^(?:kund\s*-?(?:nummer|nr)|customer (?:no|number))\b\.?/i,
  yourRef: /^(?:er(?:t)? ref(?:erens)?|your ref(?:erence)?)\b\.?/i,
  ourRef: /^(?:vår(?:t)? ref(?:erens)?|our ref(?:erence)?)\b\.?/i,
  interest: /^(?:dröjsmåls\s*-?ränta|late interest)\b/i,
  payable: /^(?:summa |belopp |totalt? |kvar )?att (?:betala|erhålla)(?! senast)(?: \(?[a-z]{3}\)?)?|^(?:amount due|total due|fakturabelopp|slutsumma|totalbelopp|total(?:t|summa)? ink)/i,
  total: /^(?:totalt?|totalsumma|summa)\b(?!.*ex)/i,
  net: /^(?:netto|nettobelopp|delsumma|subtotal|(?:summa|total|totalt|belopp)? ?(?:exkl|ex|excl)\b)/i,
  vat: /^(?:varav )?(?:moms|vat)\b/i,
};
const OTHER_LABEL = /^(?:sida|page|ocr|bankgiro|plusgiro|bg|pg|iban|bic|swift|telefon|tel|e-?post|org|vat|momsreg|leverans|order|ert|er|vår|valuta|moms|kund|adress|betal)/i;
const isLabel = (text: string) =>
  OTHER_LABEL.test(text) || Object.values(LABEL).some((l) => l.test(text));

type Lines = Map<number, Cell[]>;

/** Finds a value beside its label, or in the lines right below it. */
function findValue<T>(cells: Cell[], lines: Lines, label: RegExp, read: (text: string) => T | undefined): T[] {
  const found: T[] = [];
  for (const cell of cells) {
    const m = label.exec(cell.text);
    if (!m) continue;
    const add = (text: string | undefined) => {
      const value = text ? read(text) : undefined;
      if (value !== undefined) found.push(value);
      return value !== undefined;
    };
    const rest = cell.text.slice(m[0].length).replace(/^[\s:.#]+/, "");
    if (add(rest)) continue;
    const next = lines.get(cell.line)!.find((c) => c.x > cell.x);
    if (next && !isLabel(next.text) && add(next.text.replace(/^[\s:]+/, ""))) continue;
    for (const step of [1, 2]) {
      const below = lines.get(cell.line + step)?.find((c) => c.x < cell.x2 + 4 && c.x2 > cell.x - 4);
      if (below && isLabel(below.text)) break;
      if (add(below?.text)) break;
    }
  }
  return found;
}

// ─── Rows ────────────────────────────────────────────────────────────────────

const COLUMNS = {
  text: /^(?:benämning|beskrivning|produkt|specifikation|text|artikel(?:benämning)?|description|item|vara|avser)$/i,
  code: /^(?:art(?:ikel)?\.?\s*-?(?:nr|nummer|no)\.?|nr|pos|rad|kod)\.?$/i,
  quantity: /^(?:antal|lev(?:ererat)?\.?(?: antal)?|kvantitet|qty|quantity)\.?$/i,
  unit: /^(?:enhet|enh|unit)\.?$/i,
  price: /^(?:[àáa]\s*-?\s*pris|pris(?:\/(?:st|enhet))?|styckpris|enhetspris|unit price|price)(?: ?\(?(?:ex|exkl|sek|kr).*)?$/i,
  vat: /^(?:moms(?:sats)?|vat)(?: ?\(?%\)?)?$/i,
  amount: /^(?:belopp|summa|total(?:t|summa)?|radsumma|radbelopp|netto|amount|line total)(?: ?\(?(?:ex|exkl|sek|kr).*)?$/i,
  other: /^(?:rabatt|rab|disc(?:ount)?|datum|date)\.?(?: ?%)?$/i,
};
type Column = keyof typeof COLUMNS;
type Row = { description: string; details: string[]; quantity?: string; unit?: string; vat?: number; amount: number };

function readRows(lines: Lines): Row[] {
  const rows: Row[] = [];
  let header: { column: Column; cell: Cell }[] | null = null;
  let lastLine = -1;
  for (const [line, cells] of [...lines].sort((a, b) => a[0] - b[0])) {
    const names = cells.flatMap((cell) => {
      const column = (Object.keys(COLUMNS) as Column[]).find((k) => COLUMNS[k].test(cell.text));
      return column ? [{ column, cell }] : [];
    });
    if (names.length >= 2 && names.some((n) => n.column === "text") && names.some((n) => n.column === "amount")) {
      // With both "Artikel" and "Beskrivning", the first one holds article codes.
      const texts = names.filter((n) => n.column === "text");
      if (texts.length > 1) for (const n of texts) if (/^artikel$/i.test(n.cell.text)) n.column = "code";
      header = names;
      lastLine = line;
      continue;
    }
    if (!header) continue;
    // The totals below the table, or the next page, end it.
    if (line - lastLine > 4 || cells.some((c) => LABEL.payable.test(c.text) || LABEL.net.test(c.text) || LABEL.total.test(c.text) || LABEL.vat.test(c.text) || /^öres/i.test(c.text))) {
      header = null;
      continue;
    }
    lastLine = line;
    const byColumn = new Map<Column, string>();
    for (const cell of cells) {
      const distance = (h: Cell) => Math.min(Math.abs(h.x - cell.x), Math.abs(h.x2 - cell.x2), Math.abs(h.x + h.x2 - cell.x - cell.x2) / 2);
      const nearest = header.reduce((a, b) => (distance(b.cell) < distance(a.cell) ? b : a));
      byColumn.set(nearest.column, [byColumn.get(nearest.column), cell.text].filter(Boolean).join(" "));
    }
    const amount = readAmount(byColumn.get("amount") ?? "");
    const text = byColumn.get("text") ?? "";
    if (amount !== undefined && text) {
      const vat = /^(\d{1,2})(?:[.,]0+)? ?%?$/.exec(byColumn.get("vat") ?? "");
      rows.push({ description: text, details: [], quantity: byColumn.get("quantity"), unit: byColumn.get("unit"), vat: vat ? Number(vat[1]) : undefined, amount });
    } else if (rows.length) {
      const row = rows.at(-1)!;
      const more = cells.map((c) => c.text).join(" ");
      // A long description that continues on the next line.
      if (!row.details.length && /^\p{Ll}/u.test(more) && !/^(?:reg|chassi|årsm|mätar|miltal)/.test(more)) row.description += ` ${more}`;
      else row.details.push(more);
    }
  }
  return rows;
}

/** Quantity and price that give exactly the amount on the invoice. */
function splitAmount(row: Row): Pick<InvoiceItem, "quantity" | "unit" | "unit_price"> {
  const m = /^(-?\d+(?:[ .,]\d+)?)\s*([a-zåäö]{1,6})?\.?$/i.exec(row.quantity ?? "");
  const quantity = m ? Number(m[1].replace(" ", "").replace(",", ".")) : 1;
  const unit = row.unit || m?.[2] || "st";
  const price = round2(row.amount / quantity);
  return quantity && Number.isFinite(price) && round2(price * quantity) === row.amount
    ? { quantity, unit, unit_price: price }
    : { quantity: 1, unit, unit_price: row.amount };
}

// ─── Totals ──────────────────────────────────────────────────────────────────

const RATES = [25, 12, 6];
const near = (a: number, b: number, tolerance = 0.51) => Math.abs(a - b) <= tolerance;

/** Net, VAT and total. They are only trusted when they add up. */
function readTotals(cells: Cell[], lines: Lines, allText: string) {
  const labelled = (label: RegExp) =>
    findValue(cells, lines, label, (t) => readAmount(t) ?? amountsIn(t).at(-1)).filter((n) => n !== 0);
  const payable = labelled(LABEL.payable);
  const candidates = [...new Set([...payable, ...labelled(LABEL.total)])].sort((a, b) => Math.abs(b) - Math.abs(a));
  const amounts = [...new Set(cells.flatMap((c) => {
    const whole = readAmount(c.text);
    return whole !== undefined && Math.abs(whole) >= 1 ? [whole] : amountsIn(c.text);
  }))];

  const split = (total: number) => {
    let best: { net: number; vat: number; off: number } | undefined;
    for (const net of amounts) {
      for (const rate of RATES) {
        const vat = round2((net * rate) / 100);
        const printed = amounts.find((a) => near(a, vat, 1));
        const off = Math.abs(net + (printed ?? vat) - total);
        if (printed !== undefined && printed !== 0 && off <= 0.51 && (!best || off < best.off)) best = { net, vat: printed, off };
      }
    }
    if (best) return best;
    // Several VAT rates on one invoice.
    for (const net of labelled(LABEL.net))
      for (const vat of amounts)
        if (net !== total && near(net + vat, total)) return { net, vat, off: 0 };
  };

  for (const total of candidates) {
    const parts = split(total);
    if (parts) return { total, net: parts.net, vat: parts.vat };
  }
  const total = payable.sort((a, b) => Math.abs(b) - Math.abs(a))[0] ?? candidates[0];
  if (total === undefined) {
    const sums = amounts.filter((a) => Math.abs(a) >= 1 && split(a)).sort((a, b) => Math.abs(b) - Math.abs(a));
    return sums.length ? { total: sums[0], net: split(sums[0])!.net, vat: split(sums[0])!.vat } : {};
  }
  const withoutVat = /omvänd (?:skatt|betalnings|moms)|reverse charge|vinstmarginal|marginalbeskattning|\bVMB\b|momsfri|undantag från (?:skatteplikt|moms)|(?:moms|vat):? ?0(?:[.,]00)?(?: ?%| ?kr|\s|$)|(?<!\d)0(?:[.,]00)? ?% ?(?:moms|vat)/i.test(allText);
  return withoutVat ? { total, net: total, vat: 0 } : { total };
}

// ─── The whole invoice ───────────────────────────────────────────────────────

const COMPANY = /^(.*?[\p{L}\d)&.]\s(?:AB|aktiebolag|HB|KB|handelsbolag|ek\.? ?för\.?|Oy|GmbH(?: & Co\.? KG)?|A\/S|ApS|AS|Ltd|Limited|B\.?V\.?|S\.?A\.?|Sp\. ?z ?o\. ?o\.?|SIA|UAB|OÜ|s\.r\.o\.?)(?: \(publ\))?)(?=$|[\s,;.])/iu;

function readCompany(cells: Cell[]): Cell | undefined {
  const found = new Map<string, { cell: Cell; count: number }>();
  for (const cell of cells) {
    const text = cell.text.replace(/^(?:leverantör|säljare|avsändare|kund|köpare|betala till|betalningsmottagare|mottagare|från|supplier|seller|företag)\s*:?\s*/i, "");
    const name = COMPANY.exec(text)?.[1];
    if (!name || name.length > 60 || OWN_NAME.test(name) || /:/.test(name) || /\b(?:bank|godkänd|copyright)/i.test(name)) continue;
    const key = name.toLowerCase();
    const known = found.get(key);
    if (known) known.count++;
    else found.set(key, { cell: { ...cell, text: name }, count: 1 });
  }
  return [...found.values()].sort((a, b) => b.count - a.count || b.cell.size - a.cell.size || a.cell.line - b.cell.line)[0]?.cell;
}

function readOrgNumber(text: string): string | undefined {
  const candidates = [
    ...[...text.matchAll(/org(?:anisations)?\.?\s*-?(?:nr|nummer|no)?\.?\s*:?\s*(\d{6}-?\d{4})(?!\d)/gi)].map((m) => m[1]),
    ...[...text.matchAll(/(?<![A-Z\d])SE ?(\d{6}-?\d{4}) ?01(?!\d)/gi)].map((m) => m[1]),
    ...[...text.matchAll(/(?<![\d-])(\d{6}-\d{4})(?![\d-])/g)].map((m) => m[1]),
  ].map((n) => n.replace("-", ""));
  const org = candidates.find((n) => n !== OWN_ORG && isOrgNumber(n));
  return org && `${org.slice(0, 6)}-${org.slice(6)}`;
}

export function parseInvoice(cells: Cell[]): ReadInvoice {
  const lines: Lines = new Map();
  for (const c of cells) lines.set(c.line, [...(lines.get(c.line) ?? []), c]);
  const allText = [...lines.values()].map((l) => l.map((c) => c.text).join("  ")).join("\n");
  const first = <T>(label: RegExp, read: (t: string) => T | undefined) => findValue(cells, lines, label, read)[0];
  const words = (t: string) => (/\p{L}|\d/u.test(t) && !isLabel(t) && t.length < 60 ? t : undefined);

  const result: ReadInvoice = { items: [], warnings: [] };

  const readNumber = (t: string) => {
    const token = /^[\p{L}\d][\p{L}\d/_-]*/u.exec(t)?.[0];
    return token && /\d/.test(token) && !isLabel(t) && !readDate(t) ? token : undefined;
  };
  result.invoice_number = first(LABEL.number, readNumber) ?? first(/^(?:kredit)?(?:faktura|invoice)\b/i, readNumber);
  result.invoice_date = first(LABEL.date, readDate) ?? first(LABEL.anyDate, readDate);
  result.due_date = first(LABEL.due, readDate);
  if (!result.due_date && result.invoice_date) {
    const days = first(LABEL.terms, (t) => /(\d{1,3}) ?(?:dagar|dgr|days)/i.exec(t)?.[1]);
    if (days) result.due_date = addDays(result.invoice_date, Number(days));
  }
  const unclear = /(?<!\d)(\d{1,2})\/(\d{1,2})\/\d{4}/.exec(allText);
  if (unclear && +unclear[1] <= 12 && +unclear[2] <= 12 && unclear[1] !== unclear[2])
    result.warnings.push(`Datumet ${unclear[0]} lästes som dag/månad/år. Kontrollera att datumen stämmer.`);
  result.customer_number = first(LABEL.customer, readNumber);
  result.your_reference = first(LABEL.yourRef, words);
  result.our_reference = first(LABEL.ourRef, words);
  result.late_interest = /dröjsmåls\s*-?ränta\D{0,30}?(\d{1,2}(?:[.,]\d{1,2})?) ?%/i.exec(allText)?.[1].replace(".", ",");

  const company = readCompany(cells);
  result.counterparty = company?.text ?? first(/^(?:leverantör|säljare|kund|köpare|supplier|seller|customer)\b/i, (t) => (OWN_NAME.test(t) ? undefined : words(t)));
  result.org_number = readOrgNumber(allText);
  if (company) {
    const address: string[] = [];
    for (let l = company.line + 1; address.length < 3; l++) {
      const below = lines.get(l)?.find((c) => Math.abs(c.x - company.x) < 4);
      if (!below || isLabel(below.text) || /[:@]/.test(below.text)) break;
      address.push(below.text);
    }
    if (address.some((a) => /\d/.test(a)) && !address.some((a) => OWN_NAME.test(a))) result.address = address.join("\n");
  }

  readItems(result, cells, lines, allText);
  return result;
}

function readItems(result: ReadInvoice, cells: Cell[], lines: Lines, allText: string) {
  const regs = readRegNumbers(allText);
  const rows = readRows(lines);
  const totals = readTotals(cells, lines, allText);
  let { net, vat, total } = totals;

  const detail = (text: string, re: RegExp) => re.exec(text)?.[1]?.trim() || null;
  const vehicle = (text: string) => ({
    chassis_number: detail(text.toUpperCase(), /(?<![A-Z\d])((?=[A-Z\d]*[A-Z])(?=[A-Z\d]*\d)[A-HJ-NPR-Z\d]{17})(?![A-Z\d])/)
      ?? detail(text, /(?:chassi(?:e|s)?\.?\s*-?(?:nr|nummer)?|VIN)\.?\s*:?\s*([A-Z\d]{6,17})\b/i),
    model_year: detail(text, /(?:årsmodell|årsm\.?|modellår)\s*:?\s*((?:19|20)\d{2})\b/i),
    mileage: detail(text, /(?:mätarställning|miltal|km-?ställning)\s*:?\s*(\d[\d .]*\d)/i),
  });
  const blank = { reg_number: null, chassis_number: null, model_year: null, mileage: null };

  const foreign = /\b(?:valuta|currency)\s*:?\s*(?!SEK)(EUR|USD|NOK|DKK|GBP|PLN)\b/i.exec(allText)?.[1]
    ?? cells.map((c) => c.text).filter((t) => LABEL.payable.test(t) || LABEL.total.test(t) || readAmount(t) !== undefined)
      .map((t) => /€/.test(t) ? "EUR" : /\b(EUR|USD|NOK|DKK|GBP|PLN)\b/.exec(t)?.[1]).find(Boolean);
  if (foreign) {
    result.warnings.push(`Beloppen är i ${foreign.toUpperCase()}. Räkna om dem till svenska kronor och fyll i priserna själv.`);
    result.items = [{ ...blank, ...vehicle(allText), description: rows[0]?.description ?? "", reg_number: regs.length === 1 ? regs[0] : null, quantity: 1, unit: "st", unit_price: NaN, vat_rate: vat === 0 ? 0 : 25 }];
    return;
  }

  // A credit invoice sometimes prints its amounts without a minus sign.
  const credit = /kredit(?:faktura|nota)|credit (?:note|invoice)/i.test(allText.split("\n").slice(0, 25).join("\n"));
  const flip = credit && (total ?? 0) > 0 && !/krediterar|avdrag för kreditfaktura/i.test(allText) ? -1 : 1;

  const rowSum = round2(rows.reduce((s, r) => s + r.amount, 0));
  const knownRate = net && vat !== undefined ? [...RATES, 0].find((r) => near((net! * r) / 100, vat!, 1)) : undefined;
  const rateOf = (r: Row) => r.vat ?? knownRate;
  let items: InvoiceItem[] = [];

  const rowsMatch = rows.length > 0 && net !== undefined && near(rowSum, net) && rows.every((r) => rateOf(r) !== undefined)
    && near(rows.reduce((s, r) => s + (r.amount * rateOf(r)!) / 100, 0), vat!, 1);
  if (rowsMatch) {
    items = rows.map((r) => {
      const text = [r.description, ...r.details].join("\n");
      const own = readRegNumbers(text).filter((x) => regs.includes(x));
      if (own.length > 1) result.warnings.push(`En rad gäller flera fordon (${own.join(", ")}). Dela upp den så att varje fordon får sitt pris.`);
      return { ...blank, ...vehicle(text), description: r.description, reg_number: own.length === 1 ? own[0] : null, ...splitAmount(r), vat_rate: rateOf(r)! };
    });
  } else if (net !== undefined) {
    // The rows could not be read safely, but the totals add up: one row with the right sum.
    if (knownRate === undefined) result.warnings.push("Fakturan har flera momssatser. Dela upp raderna så att momsen blir rätt.");
    else if (rows.length !== 1) result.warnings.push("Raderna kunde inte läsas var för sig, så beloppet ligger på en rad.");
    items = [{ ...blank, description: rows[0]?.description ?? "", quantity: 1, unit: "st", unit_price: net, vat_rate: knownRate ?? NaN }];
  } else {
    items = [{ ...blank, description: rows[0]?.description ?? "", quantity: 1, unit: "st", unit_price: NaN, vat_rate: NaN }];
  }

  // A single vehicle on the invoice belongs to the first row, wherever its number is printed.
  if (regs.length === 1 && !items.some((i) => i.reg_number)) items[0] = { ...items[0], ...vehicle(allText), reg_number: regs[0] };
  else if (regs.length > 1 && regs.some((r) => !items.some((i) => i.reg_number === r)) && !result.warnings.some((w) => w.includes("flera fordon")))
    result.warnings.push(`Fakturan nämner flera fordon (${regs.join(", ")}). Kontrollera att varje fordon har sin egen rad och sitt pris.`);

  if (flip < 0) {
    items = items.map((i) => ({ ...i, unit_price: -i.unit_price }));
    total = -total!;
    if (net !== undefined) net = -net;
    if (vat !== undefined) vat = -vat;
  }
  if (net !== undefined && vat !== undefined && total !== undefined && items.every((i) => Number.isFinite(i.vat_rate))) {
    const rounding = round2(total - net - vat);
    if (rounding !== 0) items.push({ ...blank, description: "Öresavrundning", quantity: 1, unit: "st", unit_price: rounding, vat_rate: 0 });
  }
  result.items = items;
  result.total = total;
}
