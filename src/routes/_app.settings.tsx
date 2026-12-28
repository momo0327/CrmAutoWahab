import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SettingsSkeleton } from "@/components/PageSkeletons";
import { LanguageSection, settingsInput, SettingsPageLayout, SettingsSection } from "@/components/SettingsLayout";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { STATUS_META, useCompanies } from "@/lib/companies";
import { useI18n } from "@/lib/i18n";
import { deleteAllCompaniesFn } from "@/lib/research.functions";

export const Route = createFileRoute("/_app/settings")({ component: SettingsPage });

type Profile = { first_name: string; last_name: string; display_phone_number: string };

function SettingsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const userId = user?.id;
  const { companies, loading, refresh } = useCompanies();
  const deleteAll = useServerFn(deleteAllCompaniesFn);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setProfileError(null);
    const { data, error } = await supabase
      .from("profiles")
      .select("first_name,last_name,display_phone_number")
      .eq("user_id", userId)
      .single();
    if (error) return setProfileError(error.message);
    const d = data as unknown as Record<keyof Profile, string | null>;
    setProfile({
      first_name: d.first_name ?? "",
      last_name: d.last_name ?? "",
      display_phone_number: d.display_phone_number ?? "",
    });
  }, [userId]);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !profile) return;
    setSaving(true);
    const payload = Object.fromEntries(Object.entries(profile).map(([k, v]) => [k, v.trim() || null]));
    const { error } = await supabase.from("profiles").update(payload as any).eq("user_id", userId);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(t("settings.saved"));
  }

  function exportCsv() {
    const rows = [
      ["Name", "Org Number", "Status", "Phones", "Website", "Contact", "Trucks", "Last Contact", "Notes"],
      ...companies.map((c) => [
        c.name, c.org_number ?? "", STATUS_META[c.status].label,
        (c.phones ?? []).join("; "), c.website ?? "", c.contact_person ?? "",
        c.trucks_info ?? "", c.last_contact ?? "", (c.notes ?? "").replace(/\n/g, " "),
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `companies-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  async function clearAll() {
    if (!user) return;
    setDeleting(true);
    try {
      await deleteEverything(user.id);
    } finally {
      setDeleting(false);
    }
  }

  async function deleteEverything(userId: string) {
    try {
      const res = await deleteAll({});
      toast.success(`${res.deleted} ${t("settings.delete.done")}`);
      refresh();
      return;
    } catch (e) {
      console.warn("Server delete failed, falling back to chunked client delete", e);
    }
    try {
      let totalDeleted = 0;
      for (;;) {
        const { data: batch, error: selErr } = await supabase
          .from("companies").select("id").eq("user_id", userId).limit(200);
        if (selErr) throw selErr;
        if (!batch || batch.length === 0) break;
        const ids = batch.map((r) => r.id);
        const { error: delErr } = await supabase.from("companies").delete().in("id", ids);
        if (delErr) throw delErr;
        totalDeleted += ids.length;
        if (batch.length < 200) break;
      }
      toast.success(`${totalDeleted} ${t("settings.delete.done")}`);
      refresh();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Failed to delete");
    }
  }

  if (loading || (!profile && !profileError)) return <SettingsSkeleton />;

  const field = (key: keyof Profile) => ({
    value: profile?.[key] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setProfile((p) => p && { ...p, [key]: e.target.value }),
    className: settingsInput,
  });

  return (
    <SettingsPageLayout subtitle={t("settings.subtitle")}>
      <SettingsSection title={t("settings.profile.title")} description={t("settings.profile.subtitle")}>
        {profileError ? (
          <p role="alert" className="text-sm text-destructive">
            {profileError}{" "}
            <button onClick={loadProfile} className="underline">{t("settings.retry")}</button>
          </p>
        ) : (
          <form onSubmit={saveProfile} className="space-y-5">
            <div className="text-sm">
              <div className="font-medium">{t("settings.email")}</div>
              <div className="text-muted-foreground mt-1 break-all">{user?.email ?? "—"}</div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 text-sm font-medium">
                <span className="block">{t("settings.first_name")}</span>
                <input autoComplete="given-name" {...field("first_name")} />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span className="block">{t("settings.last_name")}</span>
                <input autoComplete="family-name" {...field("last_name")} />
              </label>
            </div>
            <label className="block space-y-1.5 text-sm font-medium">
              <span className="block">{t("settings.caller_id")}</span>
              <input type="tel" placeholder="+46701234567" {...field("display_phone_number")} />
              <span className="block font-normal text-muted-foreground">{t("settings.caller_id.desc")}</span>
            </label>
            <Button type="submit" disabled={saving} className="gap-2">
              {saving && <Loader2 className="size-4 animate-spin" />} {t("settings.save_profile")}
            </Button>
          </form>
        )}
      </SettingsSection>

      <LanguageSection />

      <SettingsSection title={t("settings.export")} description={t("settings.export.desc")}>
        <Button variant="outline" className="gap-2" onClick={exportCsv} disabled={companies.length === 0}>
          <Download className="size-4" /> {t("settings.export.button")} ({companies.length})
        </Button>
      </SettingsSection>

      <SettingsSection title={t("settings.delete")} description={t("settings.delete.desc")}>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={deleting} className="gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive">
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} {t("settings.delete.button")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("settings.delete.confirm")}</AlertDialogTitle>
              <AlertDialogDescription>{t("settings.delete.desc")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("settings.cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => void clearAll()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                {t("settings.delete.button")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingsSection>
    </SettingsPageLayout>
  );
}
