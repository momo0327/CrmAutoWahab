import type { jsPDF } from "jspdf";
import { calcTotals, daysBetween, formatMoney, itemTotal, type Invoice } from "@/lib/invoices";

const LEFT = 16;
const RIGHT = 194;
const COL2 = 112;
const INK = "#0f172a";
const GREY = "#475569";

/** The built-in PDF font only has Western European letters. */
const WESTERN = /^[\n\r\t\x20-\x7e\u00a0-\u00ffŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™]*$/;

export type InvoiceFonts = { regular: Uint8Array; bold: Uint8Array };

/** `loadFonts` is only called when the invoice has letters such as Polish or Cyrillic ones. */
export async function renderInvoicePdf(
  inv: Invoice,
  logo: string | Uint8Array,
  loadFonts: () => Promise<InvoiceFonts>,
): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  let font = "helvetica";
  const written = [
    inv.invoice_number, inv.counterparty, inv.address, inv.org_number, inv.customer_number,
    inv.your_reference, inv.our_reference, inv.notes,
    ...inv.items.flatMap((i) => [i.description, i.unit, i.reg_number, i.chassis_number, i.model_year, i.mileage]),
  ].join("\n");
  if (!WESTERN.test(written)) {
    const fonts = await loadFonts();
    font = "LiberationSans";
    for (const style of ["regular", "bold"] as const) {
      doc.addFileToVFS(`${font}-${style}.ttf`, toBase64(fonts[style]));
      doc.addFont(`${font}-${style}.ttf`, font, style === "bold" ? "bold" : "normal");
    }
  }
  const { subtotal, vat, total, vatRows } = calcTotals(inv.items);
  // Purchases and costs are issued by someone else, so theirs must not look like our own invoice.
  const isOwn = inv.category === "sale";

  doc.setFont(font, "normal");
  const text = (
    s: string,
    x: number,
    y: number,
    o: { size?: number; bold?: boolean; color?: string; align?: "left" | "right" | "center" } = {},
  ) => {
    doc
      .setFont(font, o.bold ? "bold" : "normal")
      .setFontSize(o.size ?? 10)
      .setTextColor(o.color ?? INK);
    doc.text(s, x, y, { align: o.align ?? "left" });
  };
  const line = (y: number, color = INK, width = 0.3) => {
    doc.setDrawColor(color).setLineWidth(width);
    doc.line(LEFT, y, RIGHT, y);
  };
  const pair = (label: string, value: string | null, x: number, valueX: number, y: number) => {
    if (!value && !isOwn) return;
    text(label, x, y, { color: GREY });
    if (!value) return;
    // Long values shrink to stay inside their own column.
    const width = (x === LEFT ? COL2 - 3 : RIGHT) - valueX;
    doc.setFont(font, "normal").setFontSize(10);
    text(value, valueX, y, { size: Math.min(10, (10 * width) / doc.getTextWidth(value)) });
  };

  const tableHeader = (y: number) => {
    line(y);
    const o = { bold: true, size: 9.5 };
    text("Benämning", LEFT, y + 5.8, o);
    text("Antal", 106.5, y + 5.8, { ...o, align: "right" });
    text("Enhet", 122, y + 5.8, { ...o, align: "right" });
    text("À-pris", 150, y + 5.8, { ...o, align: "right" });
    text("Moms", 166, y + 5.8, { ...o, align: "right" });
    text("Summa", RIGHT, y + 5.8, { ...o, align: "right" });
    line(y + 9.6);
    return y + 16.5;
  };

  doc.addImage(logo, "PNG", LEFT, 18.5, 77, 16.4, "logo", "FAST");
  text(isOwn ? "Faktura" : "Fakturaunderlag", COL2, 23.8, { size: 24, bold: true });
  if (!isOwn) text("Leverantör", COL2, 53, { size: 9, color: GREY });
  pair("Fakturanummer", inv.invoice_number, COL2, 149.8, 33.8);
  pair("Fakturadatum", inv.invoice_date, COL2, 149.8, 39.3);
  pair("Förfallodatum", inv.due_date, COL2, 149.8, 44.8);

  const nameLines = splitText(doc, inv.counterparty, RIGHT - COL2, 11, true);
  nameLines.forEach((l, i) => text(l, COL2, 58.6 + i * 5.5, { size: 11, bold: true }));
  splitText(doc, inv.address ?? "", RIGHT - COL2, 10)
    .slice(0, 6 - nameLines.length)
    .forEach((l, i) => text(l, COL2, 58.6 + (nameLines.length + i) * 5.5));

  pair("Kundnummer", inv.customer_number, LEFT, 53.6, 95.2);
  pair("Org.nr", inv.org_number, LEFT, 53.6, 100.7);
  pair("Er referens", inv.your_reference, LEFT, 53.6, 106.2);
  pair("Vår referens", inv.our_reference, COL2, 149.8, 95.2);
  pair(
    "Betalningsvillkor",
    `${daysBetween(inv.invoice_date, inv.due_date)} dagar`,
    COL2,
    149.8,
    100.7,
  );
  pair(
    "Dröjsmålsränta",
    inv.late_interest != null ? `${String(inv.late_interest).replace(".", ",")} %` : null,
    COL2,
    149.8,
    106.2,
  );

  let y = tableHeader(112.7);
  for (const item of inv.items) {
    const title = splitText(doc, item.description, 78, 10, true);
    const details = [
      item.reg_number && `Reg.nr ${item.reg_number}`,
      item.chassis_number && `Chassinr ${item.chassis_number}`,
      item.model_year && `Årsmodell ${item.model_year}`,
      item.mileage && `Mätarställning ${item.mileage} km`,
    ].filter((d): d is string => !!d);
    const height = title.length * 4.9 + details.length * 4.9;
    if (y + height > 262) {
      doc.addPage();
      y = tableHeader(20);
    }
    text(String(item.quantity).replace(".", ","), 106.5, y, { align: "right" });
    text(item.unit, 122, y, { align: "right" });
    text(formatMoney(item.unit_price), 150, y, { align: "right" });
    text(`${String(item.vat_rate).replace(".", ",")} %`, 166, y, { align: "right" });
    text(formatMoney(itemTotal(item)), RIGHT, y, { align: "right" });
    for (const l of title) {
      text(l, LEFT, y, { bold: true });
      y += 4.9;
    }
    for (const d of details) {
      text(d, LEFT, y, { size: 9, color: GREY });
      y += 4.9;
    }
    y += 6;
  }

  const notes = splitText(doc, inv.notes ?? "", RIGHT - LEFT, 10);
  const vatTop = 233 - (vatRows.length - 1) * 4.5;
  const notesTop = vatTop - 6 - Math.max(notes.length - 1, 0) * 5;
  if (notesTop >= 24) {
    if (y > (notes.length ? notesTop : vatTop) - 2) doc.addPage();
    notes.forEach((l, i) => text(l, LEFT, notesTop + i * 5));
  } else {
    // Too long to sit above the totals on one page, so the text continues over several.
    for (const l of notes) {
      if (y > 262) {
        doc.addPage();
        y = 24;
      }
      text(l, LEFT, y);
      y += 5;
    }
    if (y > vatTop - 2) doc.addPage();
  }
  vatRows.forEach((r, i) =>
    text(
      `Moms ${String(r.rate).replace(".", ",")} % på ${formatMoney(r.base)} kr, ${formatMoney(r.vat)} kr`,
      LEFT,
      vatTop + i * 4.5,
      { size: 9 },
    ),
  );

  line(236.4, INK, 0.4);
  text("Exkl. moms", LEFT, 243);
  text("Moms", 95.8, 243);
  text("Att betala (SEK)", RIGHT, 243, { bold: true, align: "right" });
  text(formatMoney(subtotal), LEFT, 250, { size: 11, bold: true });
  text(formatMoney(vat), 95.8, 250, { size: 11, bold: true });
  text(formatMoney(total), RIGHT, 251, { size: 14, bold: true, align: "right" });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (p === pages) {
      line(256, INK, 0.4);
      if (isOwn) {
        labelled(doc, text, "PlusGiro", "583077-3", LEFT);
        labelled(doc, text, "IBAN", "SE45 9500 0099 6026 0583 0773", 75.9);
        labelled(doc, text, "BIC", "NDEASESS", 167.8);
      } else {
        text("Internt underlag, ersätter inte leverantörens originalfaktura.", LEFT, 263);
      }
    }
    line(267.7, "#94a3b8", 0.2);
    const cols: [number, string, string[]][] = [
      [LEFT, "Auto Wahab Export AB", ["Brattåskärrsvägen 77", "433 64 Sävedalen"]],
      [86.6, "Kontakt", ["+46 70 456 01 27", "info@autowahab.se", "www.autowahab.se"]],
      [150.7, "Företagsuppgifter", ["Org.nr 556837-8318", "Momsreg.nr SE556837831801"]],
    ];
    for (const [x, title, rows] of cols) {
      text(title, x, 274.5, { size: 9, bold: true });
      rows.forEach((r, i) => text(r, x, 280 + i * 4.7, { size: 9 }));
    }
    if (pages > 1)
      text(`Sida ${p} av ${pages}`, RIGHT, 293, { size: 8, color: GREY, align: "right" });
  }

  return doc.output("blob");
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function splitText(doc: jsPDF, s: string, width: number, size: number, bold = false): string[] {
  if (!s.trim()) return [];
  doc.setFont(doc.getFont().fontName, bold ? "bold" : "normal").setFontSize(size);
  return doc.splitTextToSize(s.trim(), width) as string[];
}

function labelled(
  doc: jsPDF,
  text: (s: string, x: number, y: number, o?: { bold?: boolean }) => void,
  label: string,
  value: string,
  x: number,
) {
  text(label, x, 263, { bold: true });
  text(value, x + doc.getTextWidth(`${label} `), 263);
}
