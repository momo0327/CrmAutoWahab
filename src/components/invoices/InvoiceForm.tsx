import { useMemo, useRef, useState } from "react";
import { Check, Loader2, Plus, Trash2, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  addDays, calcTotals, CATEGORY_LABEL, daysBetween, formatMoney, nextInvoiceNumber, normalizeReg,
  parseNumber, today, type Invoice, type InvoiceCategory, type InvoiceItem,
} from "@/lib/invoices";
import { readInvoicePdf, type ReadInvoice } from "@/lib/invoice-reader";

const db = supabase as any;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
};
// Letters the font in the invoice template does not have, for example Arabic.
const UNSUPPORTED_LETTERS = /[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]|\p{Extended_Pictographic}/u;
const inputCls = "w-full px-3 py-2 rounded-md border bg-background text-sm";

type ItemForm = {
  key: string; description: string; reg_number: string; chassis_number: string; model_year: string;
  mileage: string; quantity: string; unit: string; unit_price: string; vat_rate: string;
};

const emptyItem = (): ItemForm => ({
  key: crypto.randomUUID(), description: "", reg_number: "", chassis_number: "", model_year: "",
  mileage: "", quantity: "1", unit: "st", unit_price: "", vat_rate: "25",
});

const toForm = (i: InvoiceItem): ItemForm => ({
  key: crypto.randomUUID(), description: i.description, reg_number: i.reg_number ?? "",
  chassis_number: i.chassis_number ?? "", model_year: i.model_year ?? "", mileage: i.mileage ?? "",
  quantity: String(i.quantity).replace(".", ","), unit: i.unit,
  unit_price: String(i.unit_price).replace(".", ","), vat_rate: String(i.vat_rate).replace(".", ","),
});

/** Values the reader could not find come as NaN and are shown as empty fields. */
const toReadForm = (i: InvoiceItem, isSale: boolean): ItemForm => ({
  ...toForm(isSale ? i : { ...i, chassis_number: null, model_year: null, mileage: null }),
  ...(Number.isNaN(i.unit_price) ? { unit_price: "" } : {}),
  ...(Number.isNaN(i.vat_rate) ? { vat_rate: "" } : {}),
});

const FIELD_LABEL = {
  invoice_number: "Fakturanummer", invoice_date: "Fakturadatum", due_date: "Förfallodatum",
  counterparty: "Företag", org_number: "Org.nr",
};
const SALE_FIELD_LABEL = {
  customer_number: "Kundnummer", your_reference: "Er referens", our_reference: "Vår referens",
  late_interest: "Dröjsmålsränta", address: "Adress",
};
type ReadField = keyof typeof FIELD_LABEL | keyof typeof SALE_FIELD_LABEL;
const readFields = (category: InvoiceCategory) =>
  Object.entries(category === "sale" ? { ...FIELD_LABEL, ...SALE_FIELD_LABEL } : FIELD_LABEL) as [ReadField, string][];

type Reading = { status: "reading" } | { status: "done"; result: ReadInvoice } | { status: "failed"; message: string };

const toItem = (f: ItemForm): InvoiceItem => ({
  description: f.description.trim(),
  reg_number: normalizeReg(f.reg_number) || null,
  chassis_number: f.chassis_number.trim() || null,
  model_year: f.model_year.trim() || null,
  mileage: f.mileage.trim() || null,
  quantity: parseNumber(f.quantity),
  unit: f.unit.trim() || "st",
  unit_price: parseNumber(f.unit_price),
  vat_rate: parseNumber(f.vat_rate),
});

const validItem = (i: InvoiceItem) =>
  !!i.description && [i.quantity, i.unit_price, i.vat_rate].every(Number.isFinite) && i.vat_rate >= 0;

export function InvoiceForm({ initial, defaultCategory, invoices, onClose, onSaved }: {
  initial: Invoice | null;
  defaultCategory: InvoiceCategory;
  invoices: Invoice[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [category, setCategory] = useState(initial?.category ?? defaultCategory);
  const categoryRef = useRef(category);
  const [form, setForm] = useState(() => ({
    invoice_number: initial?.invoice_number ?? (defaultCategory === "sale" ? nextInvoiceNumber(invoices) : ""),
    counterparty: initial?.counterparty ?? "",
    address: initial?.address ?? "",
    org_number: initial?.org_number ?? "",
    customer_number: initial?.customer_number ?? "",
    your_reference: initial?.your_reference ?? "",
    our_reference: initial?.our_reference ?? "",
    invoice_date: initial?.invoice_date ?? today(),
    due_date: initial?.due_date ?? addDays(today(), 20),
    late_interest: initial ? String(initial.late_interest ?? "").replace(".", ",") : "9",
    notes: initial?.notes ?? "",
  }));
  const [items, setItems] = useState<ItemForm[]>(() =>
    initial?.items.length ? initial.items.map(toForm) : [emptyItem()],
  );
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  // What the person typed is never replaced by what was read from a file.
  const typed = useRef(new Set<string>());
  const readId = useRef(0);

  const put = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const set = (k: keyof typeof form, v: string) => {
    typed.current.add(k);
    put(k, v);
  };
  const changeItems = (change: (list: ItemForm[]) => ItemForm[]) => {
    typed.current.add("items");
    setItems(change);
  };
  const setItem = (key: string, k: keyof ItemForm, v: string) =>
    changeItems((list) => list.map((i) => (i.key === key ? { ...i, [k]: v } : i)));

  const parsed = useMemo(() => items.map(toItem), [items]);
  const totals = useMemo(
    () => calcTotals(parsed.filter((i) => [i.quantity, i.unit_price, i.vat_rate].every(Number.isFinite))),
    [parsed],
  );
  const regCount = new Set(parsed.map((i) => i.reg_number).filter(Boolean)).size;
  const missingReg = regCount !== 1 && parsed.some((i) => !i.reg_number);

  const result = reading?.status === "done" ? reading.result : null;
  const notFound = (k: ReadField) => !!result && !form[k].trim();
  const itemNotFound = (i: ItemForm, k: "description" | "unit_price" | "vat_rate") => !!result && !i[k].trim();
  const regNotFound = !!result && regCount === 0;
  const missing = result
    ? [
        ...readFields(category).filter(([k]) => notFound(k)).map(([, label]) => label),
        ...(items.some((i) => itemNotFound(i, "description")) ? ["Benämning"] : []),
        ...(regNotFound ? ["Reg.nr"] : []),
        ...(items.some((i) => itemNotFound(i, "unit_price")) ? ["À-pris"] : []),
        ...(items.some((i) => itemNotFound(i, "vat_rate")) ? ["Moms"] : []),
      ]
    : [];
  const wrongTotal = result?.total !== undefined && result.total !== totals.total;

  /** Fills in what was read. Fields that were not found are emptied, so an old default is not mistaken for a read value. */
  function fillIn(read: ReadInvoice, forCategory: InvoiceCategory) {
    setForm((f) => ({
      ...f,
      ...Object.fromEntries(
        readFields(forCategory).filter(([k]) => !typed.current.has(k)).map(([k]) => [k, read[k] ?? ""]),
      ),
    }));
    if (!typed.current.has("items")) setItems(read.items.map((i) => toReadForm(i, forCategory === "sale")));
  }

  async function readFile(f: File) {
    const id = ++readId.current;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      setReading({ status: "failed", message: "Bilder kan inte läsas automatiskt. Fyll i uppgifterna själv." });
      return;
    }
    setReading({ status: "reading" });
    try {
      const read = await readInvoicePdf(f);
      if (id !== readId.current) return;
      if (!read) {
        setReading({ status: "failed", message: "PDF:en är en inskannad bild och kan inte läsas automatiskt. Fyll i uppgifterna själv." });
        return;
      }
      fillIn(read, categoryRef.current);
      setReading({ status: "done", result: read });
    } catch (e) {
      console.error("Could not read the invoice PDF", e);
      if (id === readId.current)
        setReading({ status: "failed", message: "PDF:en kunde inte läsas, till exempel för att den är låst med lösenord. Fyll i uppgifterna själv." });
    }
  }

  function changeCategory(next: InvoiceCategory) {
    const suggested = nextInvoiceNumber(invoices);
    if (next === "sale" && !form.invoice_number && !result) put("invoice_number", suggested);
    if (next !== "sale" && !initial && !result && form.invoice_number === suggested) put("invoice_number", "");
    setCategory(next);
    categoryRef.current = next;
    if (result) fillIn(result, next);
  }

  function changeInvoiceDate(date: string) {
    typed.current.add("invoice_date");
    setForm((f) => ({
      ...f,
      invoice_date: date,
      // A due date printed on the invoice stays as it is.
      due_date: !result && date && f.invoice_date && f.due_date
        ? addDays(date, daysBetween(f.invoice_date, f.due_date)) : f.due_date,
    }));
  }

  function chooseFile(f: File | undefined) {
    if (!f) return;
    if (!FILE_TYPES[f.name.split(".").pop()?.toLowerCase() ?? ""]) {
      toast.error("Välj en PDF-, PNG- eller JPG-fil.");
      return;
    }
    if (f.size > MAX_FILE_SIZE) {
      toast.error("Filen får vara högst 20 MB.");
      return;
    }
    setFile(f);
    // An invoice that is already saved keeps its details; only the file is replaced.
    if (!initial) void readFile(f);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.invoice_number.trim() || !form.counterparty.trim()) {
      toast.error(`Fyll i fakturanummer och ${category === "sale" ? "kund" : "leverantör"}.`);
      return;
    }
    const usesTemplate = !file && !initial?.file_path;
    if (usesTemplate && UNSUPPORTED_LETTERS.test(JSON.stringify([form, parsed]))) {
      toast.error("Fakturamallen klarar latinska, kyrilliska och grekiska bokstäver. Skriv om texten eller ladda upp en egen fil.");
      return;
    }
    if (!parsed.every(validItem)) {
      toast.error("Varje rad behöver benämning, antal, pris och moms.");
      return;
    }
    if (totals.total === 0) {
      toast.error("Fakturabeloppet kan inte vara noll.");
      return;
    }
    if (form.due_date < form.invoice_date) {
      toast.error("Förfallodatum kan inte vara före fakturadatum.");
      return;
    }
    const interest = form.late_interest.trim() ? parseNumber(form.late_interest) : null;
    if (interest !== null && !Number.isFinite(interest)) {
      toast.error("Ange dröjsmålsräntan som ett tal.");
      return;
    }

    if (wrongTotal && !confirm(`Totalen på fakturan är ${formatMoney(result!.total!)} kr, men raderna blir ${formatMoney(totals.total)} kr. Vill du spara ändå?`)) return;

    setSaving(true);
    let uploaded: string | null = null;
    if (file) {
      const ext = file.name.split(".").pop()!.toLowerCase();
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("invoices").upload(path, file, { contentType: FILE_TYPES[ext] });
      if (error) {
        setSaving(false);
        toast.error(`Filen kunde inte laddas upp: ${error.message}`);
        return;
      }
      uploaded = path;
    }

    const text = (s: string) => s.trim() || null;
    const payload = {
      category,
      invoice_number: form.invoice_number.trim(),
      counterparty: form.counterparty.trim(),
      address: text(form.address), org_number: text(form.org_number),
      customer_number: text(form.customer_number), your_reference: text(form.your_reference),
      our_reference: text(form.our_reference), invoice_date: form.invoice_date, due_date: form.due_date,
      late_interest: interest, notes: text(form.notes), items: parsed,
      subtotal: totals.subtotal, vat: totals.vat, total: totals.total,
      ...(uploaded ? { file_path: uploaded, file_name: file!.name } : {}),
    };
    const { error } = initial
      ? await db.from("invoices").update(payload).eq("id", initial.id).select("id").single()
      : await db.from("invoices").insert(payload).select("id").single();
    if (error) {
      if (uploaded) await supabase.storage.from("invoices").remove([uploaded]);
      setSaving(false);
      toast.error(error.code === "23505"
        ? `Fakturanummer ${payload.invoice_number} används redan för en försäljning.` : error.message);
      return;
    }
    if (uploaded && initial?.file_path) await supabase.storage.from("invoices").remove([initial.file_path]);
    toast.success(initial ? "Fakturan är uppdaterad" : "Fakturan är sparad");
    await onSaved();
  }

  const isSale = category === "sale";
  const currentFile = file?.name ?? initial?.file_name;

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{initial ? "Redigera faktura" : "Ny faktura"}</DialogTitle>
          <DialogDescription>
            {isSale
              ? "En PDF skapas automatiskt enligt er fakturamall. Om du laddar upp en egen fil används den i stället."
              : "Ladda upp fakturan som PDF så fylls uppgifterna i automatiskt. Kontrollera dem innan du sparar."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(CATEGORY_LABEL) as InvoiceCategory[]).map((c) => (
              <button key={c} type="button" onClick={() => changeCategory(c)} aria-pressed={category === c}
                className={`px-3.5 py-2 rounded-full border text-sm ${category === c ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-3 rounded-lg border-2 border-dashed p-4 text-sm cursor-pointer hover:bg-muted/50 focus-within:border-primary">
            <Upload className="size-5 text-muted-foreground shrink-0" />
            <span className="truncate">{currentFile ?? "Ladda upp fakturafil (PDF, PNG eller JPG)"}</span>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>

          {reading && (
            <div role="status" className={`rounded-lg border px-4 py-3 text-sm space-y-1 ${reading.status === "failed" || missing.length || result?.warnings.length ? "border-warning/50 bg-warning/10" : "bg-card"}`}>
              {reading.status === "reading" ? (
                <p className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Läser fakturan…</p>
              ) : reading.status === "failed" ? (
                <p>{reading.message}</p>
              ) : (
                <>
                  <p className="font-medium">Uppgifterna är hämtade från fakturan. Kontrollera dem innan du sparar.</p>
                  {missing.length > 0 && <p>Hittades inte, fyll i själv om det behövs: <strong>{missing.join(", ")}</strong></p>}
                  {result!.warnings.map((w) => <p key={w}>{w}</p>)}
                  {result!.total === undefined && <p>Ingen total i kronor kunde läsas, så beloppen kan inte kontrolleras automatiskt.</p>}
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Fakturanummer *" missing={notFound("invoice_number")}><input required value={form.invoice_number} onChange={(e) => set("invoice_number", e.target.value)} className={inputCls} /></Field>
            <Field label="Fakturadatum *" missing={notFound("invoice_date")}><input required type="date" value={form.invoice_date} onChange={(e) => changeInvoiceDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Förfallodatum *" missing={notFound("due_date")}><input required type="date" value={form.due_date} onChange={(e) => set("due_date", e.target.value)} className={inputCls} /></Field>
            <Field label={isSale ? "Kund *" : "Leverantör *"} missing={notFound("counterparty")}><input required value={form.counterparty} onChange={(e) => set("counterparty", e.target.value)} className={inputCls} /></Field>
            <Field label="Org.nr" missing={notFound("org_number")}><input value={form.org_number} onChange={(e) => set("org_number", e.target.value)} className={inputCls} /></Field>
            {isSale && (
              <>
                <Field label="Kundnummer" missing={notFound("customer_number")}><input value={form.customer_number} onChange={(e) => set("customer_number", e.target.value)} className={inputCls} /></Field>
                <Field label="Er referens" missing={notFound("your_reference")}><input value={form.your_reference} onChange={(e) => set("your_reference", e.target.value)} className={inputCls} /></Field>
                <Field label="Vår referens" missing={notFound("our_reference")}><input value={form.our_reference} onChange={(e) => set("our_reference", e.target.value)} className={inputCls} /></Field>
                <Field label="Dröjsmålsränta (%)" missing={notFound("late_interest")}><input inputMode="decimal" value={form.late_interest} onChange={(e) => set("late_interest", e.target.value)} className={inputCls} /></Field>
                <div className="sm:col-span-3">
                  <Field label="Adress" missing={notFound("address")}><textarea rows={2} value={form.address} onChange={(e) => set("address", e.target.value)} placeholder={"Gatuadress\nPostnummer och ort"} className={inputCls} /></Field>
                </div>
              </>
            )}
          </div>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Rader</h3>
            {items.map((i) => (
              <div key={i.key} className="rounded-lg border bg-card p-3 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-3">
                  <div className="col-span-2 sm:col-span-4"><Field label="Benämning *" missing={itemNotFound(i, "description")}><input value={i.description} onChange={(e) => setItem(i.key, "description", e.target.value)} className={inputCls} /></Field></div>
                  <div className="sm:col-span-2"><Field label="Reg.nr" missing={regNotFound}><input value={i.reg_number} onChange={(e) => setItem(i.key, "reg_number", e.target.value.toUpperCase())} className={`${inputCls} font-mono`} /></Field></div>
                  <div className="sm:col-span-1"><Field label="Antal"><input inputMode="decimal" value={i.quantity} onChange={(e) => setItem(i.key, "quantity", e.target.value)} className={`${inputCls} px-2`} /></Field></div>
                  <div className="sm:col-span-1"><Field label="Enhet"><input value={i.unit} onChange={(e) => setItem(i.key, "unit", e.target.value)} className={`${inputCls} px-2`} /></Field></div>
                  <div className="sm:col-span-2"><Field label="À-pris exkl. moms *" missing={itemNotFound(i, "unit_price")}><input inputMode="decimal" value={i.unit_price} onChange={(e) => setItem(i.key, "unit_price", e.target.value)} className={inputCls} /></Field></div>
                  <div className="sm:col-span-1"><Field label="Moms %" missing={itemNotFound(i, "vat_rate")}><input inputMode="decimal" value={i.vat_rate} onChange={(e) => setItem(i.key, "vat_rate", e.target.value)} className={`${inputCls} px-2`} /></Field></div>
                  <div className="sm:col-span-1 flex items-end justify-end">
                    <button type="button" aria-label="Ta bort rad" disabled={items.length === 1} onClick={() => changeItems((l) => l.filter((x) => x.key !== i.key))}
                      className="size-9 inline-flex items-center justify-center rounded-md text-destructive hover:bg-destructive/10 disabled:opacity-30"><Trash2 className="size-4" /></button>
                  </div>
                </div>
                {isSale && i.reg_number && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Chassinr"><input value={i.chassis_number} onChange={(e) => setItem(i.key, "chassis_number", e.target.value)} className={inputCls} /></Field>
                    <Field label="Årsmodell"><input value={i.model_year} onChange={(e) => setItem(i.key, "model_year", e.target.value)} className={inputCls} /></Field>
                    <Field label="Mätarställning (km)"><input value={i.mileage} onChange={(e) => setItem(i.key, "mileage", e.target.value)} className={inputCls} /></Field>
                  </div>
                )}
              </div>
            ))}
            <button type="button" onClick={() => changeItems((l) => [...l, emptyItem()])} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-sm hover:bg-muted">
              <Plus className="size-4" /> Lägg till rad
            </button>
            {missingReg && (
              <p className="text-xs text-muted-foreground">Rader utan registreringsnummer räknas inte med i något fordons resultat.</p>
            )}
          </section>

          <Field label={isSale ? "Text på fakturan" : "Anteckning"}><textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} className={inputCls} /></Field>

          {wrongTotal && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
              <TriangleAlert className="size-4 mt-0.5 shrink-0" />
              Totalen på fakturan är {formatMoney(result!.total!)} kr, men raderna blir {formatMoney(totals.total)} kr. Kontrollera raderna.
            </p>
          )}
          <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
            <dl className="flex gap-6 text-sm tabular-nums">
              <div><dt className="text-xs text-muted-foreground">Exkl. moms</dt><dd>{formatMoney(totals.subtotal)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Moms</dt><dd>{formatMoney(totals.vat)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Att betala</dt><dd className="font-semibold">{formatMoney(totals.total)} kr</dd></div>
            </dl>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 text-sm rounded-md hover:bg-muted">Avbryt</button>
              <button type="submit" disabled={saving || reading?.status === "reading"} className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Spara faktura
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** `missing` marks a field that could not be read from the uploaded file. */
function Field({ label, missing = false, children }: { label: string; missing?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block space-y-1 ${missing ? "[&>:is(input,textarea)]:border-warning [&>:is(input,textarea)]:bg-warning/10" : ""}`}>
      <span className="block text-xs text-muted-foreground whitespace-nowrap">{label}</span>
      {children}
    </label>
  );
}
