import { supabase } from "@/integrations/supabase/client";
import fontBold from "@/assets/fonts/LiberationSans-Bold.ttf";
import fontRegular from "@/assets/fonts/LiberationSans-Regular.ttf";
import logo from "@/assets/logo.png";
import { CATEGORY_LABEL, type Invoice } from "@/lib/invoices";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

const assets = new Map<string, Promise<Uint8Array>>();

/** Fetches a file that belongs to the invoice template once, and tries again if it failed. */
function loadAsset(url: string): Promise<Uint8Array> {
  let bytes = assets.get(url);
  if (!bytes) {
    bytes = fetch(url)
      .then(async (r) => {
        if (!r.ok) throw new Error("Kunde inte läsa in fakturamallen");
        return new Uint8Array(await r.arrayBuffer());
      })
      .catch((e) => {
        assets.delete(url);
        throw e;
      });
    assets.set(url, bytes);
  }
  return bytes;
}

async function loadFonts() {
  const [regular, bold] = await Promise.all([loadAsset(fontRegular), loadAsset(fontBold)]);
  return { regular, bold };
}

export async function getInvoiceDocument(inv: Invoice): Promise<{ blob: Blob; name: string }> {
  const base = `${CATEGORY_LABEL[inv.category]} ${inv.invoice_number} ${inv.counterparty}`
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();
  if (!inv.file_path)
    return { blob: await renderInvoicePdf(inv, await loadAsset(logo), loadFonts), name: `${base}.pdf` };
  const { data, error } = await supabase.storage.from("invoices").download(inv.file_path);
  if (error) throw error;
  return { blob: data, name: `${base}.${inv.file_path.split(".").pop()}` };
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function printBlob(blob: Blob) {
  document.getElementById("invoice-print-frame")?.remove();
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.id = "invoice-print-frame";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  frame.src = url;
  document.body.appendChild(frame);
  setTimeout(() => URL.revokeObjectURL(url), 300_000);
}

/** Downloads every invoice document as one zip and returns the invoices that could not be included. */
export async function downloadInvoicesZip(invoices: Invoice[], zipName: string) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const failed: Invoice[] = [];
  const queue = [...invoices];
  const used = new Set<string>();
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let inv = queue.shift(); inv; inv = queue.shift()) {
        try {
          const { blob, name } = await getInvoiceDocument(inv);
          const unique = used.has(name) ? name.replace(/(\.\w+)$/, ` ${inv.id.slice(0, 8)}$1`) : name;
          used.add(unique);
          zip.file(unique, blob);
        } catch {
          failed.push(inv);
        }
      }
    }),
  );
  if (used.size) saveBlob(await zip.generateAsync({ type: "blob" }), zipName);
  return { count: used.size, failed };
}
