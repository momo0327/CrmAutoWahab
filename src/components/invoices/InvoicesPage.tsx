import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ListSkeleton } from "@/components/PageSkeletons";
import { InvoiceDetail, StatusBadge } from "@/components/invoices/InvoiceDetail";
import { InvoiceForm } from "@/components/invoices/InvoiceForm";
import { downloadInvoicesZip } from "@/lib/invoice-files";
import {
  buildVehicles, CATEGORY_LABEL, formatMoney, invoiceRegs, invoiceStatus, normalizeReg, parseRegNumbers,
  remainingAmount, round2, STATUS_LABEL, today,
  type Invoice, type InvoiceCategory, type InvoiceStatus, type VehicleResult,
} from "@/lib/invoices";

const db = supabase as any;
const PAGE = 1000;
const ROWS = 100;
const inputCls = "px-3 py-2 rounded-md border bg-card text-sm";
const TABS = { invoices: "Fakturor", stock: "Lager", vehicle: "Resultat per fordon", overview: "Ekonomisk översikt" };
type Tab = keyof typeof TABS;

async function fetchInvoices(): Promise<Invoice[]> {
  const all: Invoice[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("invoices")
      .select("*, invoice_payments(id,amount,paid_at)")
      .order("invoice_date", { ascending: false }).order("id")
      .order("paid_at", { referencedTable: "invoice_payments" })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

export function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("invoices");
  const [category, setCategory] = useState<InvoiceCategory>("purchase");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [form, setForm] = useState<{ initial: Invoice | null } | null>(null);

  const load = useCallback(async () => {
    try {
      setInvoices(await fetchInvoices());
      setLoadError(null);
    } catch (e) {
      setLoadError((e as { message?: string })?.message ?? "Okänt fel");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const vehicles = useMemo(() => buildVehicles(invoices ?? []), [invoices]);
  const detail = invoices?.find((i) => i.id === detailId);

  return (
    <div className="p-4 sm:p-8 space-y-6 w-full">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <h1 className="font-display text-3xl tracking-wide uppercase">Fakturor</h1>
        <button onClick={() => setForm({ initial: null })} disabled={!invoices} className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm hover:opacity-90 disabled:opacity-50">
          <Plus className="size-4" /> Ny faktura
        </button>
      </header>

      <nav className="flex gap-1 border-b overflow-x-auto">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
            className={`px-4 py-2 text-sm font-medium border-b-2 whitespace-nowrap ${tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {TABS[t]}
          </button>
        ))}
      </nav>

      {loadError && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Fakturorna kunde inte hämtas: {loadError} <button onClick={load} className="underline ml-2">Försök igen</button>
        </div>
      )}
      {!invoices ? (
        !loadError && <ListSkeleton rows={8} />
      ) : tab === "invoices" ? (
        <InvoiceList invoices={invoices} category={category} setCategory={setCategory} onOpen={setDetailId} onChanged={load} />
      ) : tab === "stock" ? (
        <Stock vehicles={vehicles} />
      ) : tab === "vehicle" ? (
        <VehicleSearch vehicles={vehicles} onOpen={setDetailId} />
      ) : (
        <Overview invoices={invoices} />
      )}

      {detail && !form && (
        <InvoiceDetail invoice={detail} onClose={() => setDetailId(null)} onEdit={() => setForm({ initial: detail })} onChanged={load} />
      )}
      {form && invoices && (
        <InvoiceForm initial={form.initial} defaultCategory={category} invoices={invoices}
          onClose={() => setForm(null)} onSaved={async () => { await load(); setForm(null); }} />
      )}
    </div>
  );
}

function InvoiceList({ invoices, category, setCategory, onOpen, onChanged }: {
  invoices: Invoice[];
  category: InvoiceCategory;
  setCategory: (c: InvoiceCategory) => void;
  onOpen: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<InvoiceStatus | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(ROWS);
  const [paying, setPaying] = useState<string | null>(null);

  const matches = useMemo(() => {
    const text = q.trim().toLowerCase();
    const reg = normalizeReg(q);
    return invoices.filter((i) =>
      (!status || invoiceStatus(i) === status) && (!from || i.invoice_date >= from) && (!to || i.invoice_date <= to) &&
      (!text || i.invoice_number.toLowerCase().includes(text) || i.counterparty.toLowerCase().includes(text) ||
        (!!reg && invoiceRegs(i).some((r) => r.includes(reg)))),
    );
  }, [invoices, q, status, from, to]);
  const rows = matches.filter((i) => i.category === category);
  const filtering = !!(q || status || from || to);

  async function markPaid(inv: Invoice) {
    setPaying(inv.id);
    const { error } = await db.from("invoice_payments").insert({ invoice_id: inv.id, amount: remainingAmount(inv), paid_at: today() });
    if (error) toast.error(error.message);
    else {
      toast.success(`Faktura ${inv.invoice_number} är markerad som betald`);
      await onChanged();
    }
    setPaying(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(CATEGORY_LABEL) as InvoiceCategory[]).map((c) => (
          <button key={c} onClick={() => { setCategory(c); setLimit(ROWS); }} aria-pressed={category === c}
            className={`px-3.5 py-2 rounded-full border text-sm ${category === c ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>
            {CATEGORY_LABEL[c]} ({matches.filter((i) => i.category === c).length})
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input aria-label="Sök faktura" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reg.nr, företag eller fakturanummer" className={`${inputCls} w-full pl-9`} />
        </div>
        <select aria-label="Betalningsstatus" value={status} onChange={(e) => setStatus(e.target.value as InvoiceStatus | "")} className={inputCls}>
          <option value="">Alla statusar</option>
          {(Object.keys(STATUS_LABEL) as InvoiceStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        {filtering && <button onClick={() => { setQ(""); setStatus(""); setFrom(""); setTo(""); }} className="text-sm underline text-muted-foreground hover:text-foreground">Rensa</button>}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-12 text-center text-sm text-muted-foreground">
          {filtering ? "Inga fakturor matchar sökningen i den här kategorin." : "Inga fakturor här än. Välj Ny faktura för att lägga till den första."}
        </p>
      ) : (
        <Table head={["Nummer", "Företag", "Reg.nr", "Datum", "Förfaller", "Status", "Totalt inkl. moms", ""]} right={[6]}>
          {rows.slice(0, limit).map((i) => {
            const s = invoiceStatus(i);
            const regs = invoiceRegs(i);
            return (
              <tr key={i.id} onClick={() => onOpen(i.id)} className="hover:bg-muted/40 cursor-pointer">
                <Td><button className="font-medium hover:underline">{i.invoice_number}</button></Td>
                <Td>{i.counterparty}</Td>
                <Td><span className="font-mono text-xs">{regs.slice(0, 2).join(", ")}{regs.length > 2 && ` +${regs.length - 2}`}</span></Td>
                <Td>{i.invoice_date}</Td>
                <Td>{i.due_date}</Td>
                <Td><StatusBadge status={s} /></Td>
                <Td right>
                  {formatMoney(i.total)}
                  {s !== "paid" && remainingAmount(i) !== i.total && <div className="text-xs text-muted-foreground">Kvar {formatMoney(remainingAmount(i))}</div>}
                </Td>
                <Td right>
                  {s !== "paid" && (
                    <button disabled={paying !== null} onClick={(e) => { e.stopPropagation(); void markPaid(i); }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs hover:bg-muted disabled:opacity-50">
                      {paying === i.id ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />} Markera betald
                    </button>
                  )}
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {rows.length > limit && <button onClick={() => setLimit((l) => l + ROWS)} className="px-4 py-2 rounded-md border text-sm hover:bg-muted">Visa fler ({rows.length - limit})</button>}
    </div>
  );
}

function Stock({ vehicles }: { vehicles: Map<string, VehicleResult> }) {
  const [text, setText] = useState("");
  const [zipping, setZipping] = useState(false);
  const regs = useMemo(() => parseRegNumbers(text), [text]);
  const found = regs.map((r) => vehicles.get(r));
  const inStock = found.filter((v): v is VehicleResult => v?.purchase != null && v.sale == null);
  const value = round2(inStock.reduce((s, v) => s + v.purchase!, 0));
  const invoices = [...new Map(found.flatMap((v) => v?.invoices ?? []).map((i) => [i.id, i])).values()];

  async function downloadAll() {
    setZipping(true);
    try {
      const { count, failed } = await downloadInvoicesZip(invoices, `Lagerfakturor ${today()}.zip`);
      if (failed.length) toast.warning(`${count} fakturor laddades ner. Kunde inte hämtas: ${failed.map((i) => i.invoice_number).join(", ")}`, { duration: 12000 });
      else toast.success(`${count} fakturor laddades ner`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setZipping(false);
  }

  return (
    <div className="space-y-5">
      <label className="block space-y-2 max-w-2xl">
        <span className="text-sm font-medium">Registreringsnummer</span>
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Klistra in ett eller flera, till exempel:\nABC123\nDEF45G"} className={`${inputCls} w-full font-mono`} />
      </label>
      {regs.length > 0 && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Totalt lagervärde exkl. moms</p>
              <p className="text-3xl font-semibold tabular-nums">{formatMoney(value)} kr</p>
              <p className="text-sm text-muted-foreground">{inStock.length} av {regs.length} fordon i lager. Sålda fordon räknas inte med.</p>
            </div>
            <button onClick={downloadAll} disabled={zipping || invoices.length === 0} className="inline-flex items-center gap-2 px-4 py-2 rounded-md border text-sm hover:bg-muted disabled:opacity-50">
              {zipping ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Ladda ner alla fakturor ({invoices.length})
            </button>
          </div>
          <Table head={["Reg.nr", "Fordon", "Läge", "Fakturor", "Inköpspris exkl. moms"]} right={[4]}>
            {regs.map((r, n) => {
              const v = found[n];
              return (
                <tr key={r}>
                  <Td><span className="font-mono">{r}</span></Td>
                  <Td>{v?.name || "—"}</Td>
                  <Td>{!v ? <span className="text-destructive">Inga fakturor hittades</span> : v.sale != null ? "Såld" : v.purchase == null ? <span className="text-destructive">Inköpsfaktura saknas</span> : "I lager"}</Td>
                  <Td>{v?.invoices.map((i) => i.invoice_number).join(", ") || "—"}</Td>
                  <Td right>{v?.purchase != null ? formatMoney(v.purchase) : "—"}</Td>
                </tr>
              );
            })}
          </Table>
        </>
      )}
    </div>
  );
}

function VehicleSearch({ vehicles, onOpen }: { vehicles: Map<string, VehicleResult>; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const reg = normalizeReg(q);
  const v = vehicles.get(reg);
  const suggestions = reg && !v ? [...vehicles.keys()].filter((r) => r.includes(reg)).slice(0, 8) : [];
  const money = (n: number | null) => (n == null ? "—" : `${formatMoney(n)} kr`);

  return (
    <div className="space-y-5">
      <label className="block space-y-2 max-w-xs">
        <span className="text-sm font-medium">Registreringsnummer</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ABC123" className={`${inputCls} w-full font-mono uppercase`} />
      </label>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">{suggestions.map((r) => <button key={r} onClick={() => setQ(r)} className="px-3 py-1.5 rounded-full border bg-card font-mono text-sm hover:bg-muted">{r}</button>)}</div>
      )}
      {reg && !v && suggestions.length === 0 && <p className="text-sm text-muted-foreground">Inga fakturor hittades för {reg}.</p>}
      {v && (
        <>
          <div className="max-w-xl rounded-xl border bg-card p-5 space-y-3">
            <h2 className="font-semibold"><span className="font-mono">{v.reg}</span>{v.name && ` · ${v.name}`}</h2>
            <dl className="text-sm space-y-2 tabular-nums">
              <div className="flex justify-between"><dt>Försäljningspris</dt><dd>{money(v.sale)}</dd></div>
              <div className="flex justify-between"><dt>Inköpspris</dt><dd>{money(v.purchase)}</dd></div>
              <div className="flex justify-between"><dt>Övriga kostnader</dt><dd>{money(v.other)}</dd></div>
              <div className="flex justify-between border-t pt-3 text-lg font-semibold">
                <dt>Resultat</dt>
                <dd className={v.profit == null ? "" : v.profit >= 0 ? "text-success" : "text-destructive"}>{money(v.profit)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Alla belopp är exkl. moms.{v.sale == null && " Resultatet visas när fordonet har en försäljningsfaktura."}{v.purchase == null && " Inköpsfaktura saknas, så resultatet kan inte räknas ut."}
            </p>
          </div>
          <Table head={["Nummer", "Kategori", "Företag", "Datum", "Status"]}>
            {v.invoices.map((i) => (
              <tr key={i.id} onClick={() => onOpen(i.id)} className="hover:bg-muted/40 cursor-pointer">
                <Td><button className="font-medium hover:underline">{i.invoice_number}</button></Td>
                <Td>{CATEGORY_LABEL[i.category]}</Td><Td>{i.counterparty}</Td><Td>{i.invoice_date}</Td>
                <Td><StatusBadge status={invoiceStatus(i)} /></Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </div>
  );
}

function Overview({ invoices }: { invoices: Invoice[] }) {
  const now = today();
  const year = Number(now.slice(0, 4));
  const month = Number(now.slice(5, 7));
  const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
  const presets: [string, string, string][] = [
    ["Denna månad", iso(year, month - 1, 1), iso(year, month, 0)],
    ["Förra månaden", iso(year, month - 2, 1), iso(year, month - 1, 0)],
    ["I år", `${year}-01-01`, `${year}-12-31`],
    ["Förra året", `${year - 1}-01-01`, `${year - 1}-12-31`],
    ["Allt", "", ""],
  ];
  const [from, setFrom] = useState(presets[2][1]);
  const [to, setTo] = useState(presets[2][2]);

  const inPeriod = invoices.filter((i) => (!from || i.invoice_date >= from) && (!to || i.invoice_date <= to));
  const sum = (categories: InvoiceCategory[], value: (i: Invoice) => number) =>
    round2(inPeriod.filter((i) => categories.includes(i.category)).reduce((s, i) => s + value(i), 0));
  const figures: [string, number, string][] = [
    ["Köpt för", sum(["purchase"], (i) => i.subtotal), "Inköp exkl. moms"],
    ["Sålt för", sum(["sale"], (i) => i.subtotal), "Försäljning exkl. moms"],
    ["Övriga kostnader", sum(["other"], (i) => i.subtotal), "Övriga fakturor exkl. moms"],
    ["Kvar att betala", sum(["purchase", "other"], remainingAmount), "Inköp och övriga fakturor inkl. moms"],
    ["Väntar på betalning", sum(["sale"], remainingAmount), "Försäljning inkl. moms"],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 items-center">
        {presets.map(([label, f, t]) => (
          <button key={label} onClick={() => { setFrom(f); setTo(t); }} aria-pressed={from === f && to === t}
            className={`px-3.5 py-2 rounded-full border text-sm ${from === f && to === t ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {figures.map(([label, value, hint]) => (
          <div key={label} className="rounded-xl border bg-card p-5">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums mt-1">{formatMoney(value)} kr</dd>
            <dd className="text-xs text-muted-foreground mt-1">{hint}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">Perioden gäller fakturadatum och omfattar {inPeriod.length} fakturor. Välj Allt för att se samtliga obetalda belopp.</p>
    </div>
  );
}

function DateRange({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <input type="date" aria-label="Från datum" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} text-foreground`} />
      till
      <input type="date" aria-label="Till datum" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${inputCls} text-foreground`} />
    </div>
  );
}

function Table({ head, right = [], children }: { head: string[]; right?: number[]; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-xs text-muted-foreground">
          <tr>{head.map((h, i) => <th key={i} className={`px-4 py-3 font-medium whitespace-nowrap ${right.includes(i) ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ right, children }: { right?: boolean; children: React.ReactNode }) {
  return <td className={`px-4 py-3 ${right ? "text-right tabular-nums whitespace-nowrap" : ""}`}>{children}</td>;
}
