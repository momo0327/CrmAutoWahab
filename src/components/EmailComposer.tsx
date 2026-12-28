import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useServerFn } from "@tanstack/react-start";
import { X, Send, Loader2, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { sendEmailFn, getEmailTemplatesFn } from "@/lib/email.functions";

type Template = {
  id: string;
  name: string;
  subject: string;
  body: string;
  is_shared: boolean;
};

type Props = {
  companyId: string;
  companyName: string;
  contactName?: string | null;
  toEmail: string;
  onClose: () => void;
  onSent?: () => void;
};

export function EmailComposer({ companyId, companyName, contactName, toEmail, onClose, onSent }: Props) {
  const nameForTemplate = contactName?.trim() || companyName;
  const sendEmail = useServerFn(sendEmailFn);
  const getTemplates = useServerFn(getEmailTemplatesFn);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [touched, setTouched] = useState({ subject: false, body: false });
  const dropRef = useRef<HTMLDivElement>(null);

  const subjectError = touched.subject && !subject.trim();
  const bodyError = touched.body && !body.trim();

  useEffect(() => {
    getTemplates({})
      .then((r) => setTemplates(r.templates as unknown as Template[]))
      .catch(() => {})
      .finally(() => setTemplatesLoading(false));
  }, [getTemplates]);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) setShowTemplates(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  function applyTemplate(t: Template) {
    setSelectedTemplate(t);
    const fill = (text: string) => text.replaceAll("{{name}}", nameForTemplate);
    setSubject(fill(t.subject));
    setBody(fill(t.body));
    setShowTemplates(false);
  }

  async function send() {
    setTouched({ subject: true, body: true });
    if (!subject.trim() || !body.trim()) return;
    setSending(true);
    try {
      const res = await sendEmail({
        data: {
          companyId,
          toEmail,
          toName: companyName,
          subject: subject.trim(),
          body: body.trim(),
          templateId: selectedTemplate?.id,
        },
      });
      if (!res.ok) throw new Error(res.error);
      toast.success("Mejl skickat!");
      onSent?.();
      onClose();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Kunde inte skicka mejl");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-background rounded-xl shadow-2xl w-full max-w-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "90vh" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <h2 className="font-display text-lg">Nytt mejl</h2>
          <button onClick={onClose} className="size-8 inline-flex items-center justify-center rounded-md border hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          {/* To */}
          <div className="flex items-center gap-3 text-sm">
            <span className="text-muted-foreground w-12 shrink-0">Till</span>
            <div className="flex-1 px-3 py-2 rounded-md border bg-muted/40 text-muted-foreground">
              {companyName} &lt;{toEmail}&gt;
            </div>
          </div>

          {/* Template picker */}
          <div className="relative" ref={dropRef}>
            <button
              onClick={() => setShowTemplates((o) => !o)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-sm hover:bg-muted"
            >
              {selectedTemplate ? selectedTemplate.name : "Välj mall (valfritt)"}
              <ChevronDown className={`size-3.5 transition-transform ${showTemplates ? "rotate-180" : ""}`} />
            </button>
            {showTemplates && (
              <div className="absolute top-full left-0 mt-1 w-64 bg-background border rounded-lg shadow-lg z-10 py-1 max-h-56 overflow-y-auto">
                {templatesLoading ? (
                  <div className="px-3 py-2 space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
                ) : templates.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">Inga mallar ännu</div>
                ) : (
                  templates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => applyTemplate(t)}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2"
                    >
                      <span className="flex-1 truncate">{t.name}</span>
                      {t.is_shared && <span className="text-[10px] text-muted-foreground bg-muted px-1 rounded">Delad</span>}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Subject */}
          <div className="flex items-start gap-3 text-sm">
            <span className="text-muted-foreground w-12 shrink-0 pt-2">Ämne</span>
            <div className="flex-1 space-y-1">
              <input
                value={subject}
                onChange={(e) => { setSubject(e.target.value); setTouched((t) => ({ ...t, subject: true })); }}
                onBlur={() => setTouched((t) => ({ ...t, subject: true }))}
                placeholder="Ämnesrad…"
                className={`w-full px-3 py-2 rounded-md border bg-background text-sm ${subjectError ? "border-destructive ring-1 ring-destructive/50" : ""}`}
              />
              {subjectError && <p className="text-xs text-destructive">Ämne krävs</p>}
            </div>
          </div>

          {/* Body */}
          <div className="space-y-1">
            <textarea
              value={body}
              onChange={(e) => { setBody(e.target.value); setTouched((t) => ({ ...t, body: true })); }}
              onBlur={() => setTouched((t) => ({ ...t, body: true }))}
              placeholder={`Hej ${nameForTemplate},\n\n`}
              rows={12}
              className={`w-full px-3 py-2 rounded-md border bg-background text-sm resize-none font-mono ${bodyError ? "border-destructive ring-1 ring-destructive/50" : ""}`}
            />
            {bodyError && <p className="text-xs text-destructive">Meddelande krävs</p>}
          </div>
          <p className="text-[11px] text-muted-foreground">Använd {"{{name}}"} i mallar för att automatiskt fylla i kundens namn.</p>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md hover:bg-muted">Avbryt</button>
          <button
            onClick={send}
            disabled={sending}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            Skicka mejl
          </button>
        </div>
      </div>
    </div>
  );
}
