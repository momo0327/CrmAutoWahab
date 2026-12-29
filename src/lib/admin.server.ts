// Server-only helpers — must never be imported by client modules.
import { getRequestHost, getRequestHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { Constants } from "@/integrations/supabase/types";

export async function deleteEmployee(adminUserId: string, employeeId: string, password: string) {
  if (adminUserId === employeeId) {
    return { ok: false as const, error: "You cannot delete your own account." };
  }

  // Re-verify the admin's password before destructive action.
  const { data: adminUser, error: adminLookupErr } =
    await supabaseAdmin.auth.admin.getUserById(adminUserId);
  if (adminLookupErr || !adminUser?.user?.email) {
    return { ok: false as const, error: "Could not verify admin account." };
  }

  const url = process.env.SUPABASE_URL!;
  const anonKey = process.env.SUPABASE_PUBLISHABLE_KEY!;
  const verifier = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: pwErr } = await verifier.auth.signInWithPassword({
    email: adminUser.user.email,
    password,
  });
  if (pwErr) {
    return { ok: false as const, error: "Incorrect password." };
  }
  await verifier.auth.signOut();

  // Deleting the account also removes everything linked to it (companies, calls, roles, profile...).
  // It goes first: if it fails, nothing has been lost.
  const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(employeeId);
  if (delErr) {
    return { ok: false as const, error: delErr.message };
  }
  // These tables are not linked to the account in the database.
  for (const table of ["scheduled_calls", "archive_folders", "email_categories"]) {
    const { error } = await (supabaseAdmin as any).from(table).delete().eq("user_id", employeeId);
    if (error) console.error(`Could not clean up ${table} for a deleted employee`, error);
  }
  return { ok: true as const };
}

export async function assertAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: admin only");
}

export async function listAllAuthUsers() {
  const allUsers: {
    id: string;
    email: string | null;
    created_at: string;
    needsPasswordSetup: boolean;
  }[] = [];
  let page = 1;
  for (;;) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    allUsers.push(
      ...data.users.map((u) => ({
        id: u.id,
        email: u.email ?? null,
        created_at: u.created_at,
        needsPasswordSetup:
          (u.user_metadata as { needs_password_setup?: boolean } | null)?.needs_password_setup ===
          true,
      })),
    );
    if (data.users.length < 1000) break;
    page += 1;
  }
  return allUsers;
}

/** Reads every row. Supabase returns at most 1000 per request, and paging needs a fixed order. */
export async function fetchAll<T>(builder: () => any): Promise<T[]> {
  const pageSize = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await builder().order("id").range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
  }
  return all;
}

export async function fetchOverviewData(userIds: string[]) {
  if (userIds.length === 0) {
    return { profiles: [], roles: [], companies: [], calls: [] };
  }
  const [profiles, roles, companies, calls] = await Promise.all([
    fetchAll<{ user_id: string; display_name: string | null; phone_number: string | null }>(() =>
      supabaseAdmin.from("profiles").select("user_id, display_name, phone_number").in("user_id", userIds),
    ),
    fetchAll<{ user_id: string; role: string }>(() =>
      supabaseAdmin.from("user_roles").select("user_id, role").in("user_id", userIds),
    ),
    fetchAll<{ user_id: string; status: string; last_contact: string | null }>(() =>
      supabaseAdmin.from("companies").select("user_id, status, last_contact").in("user_id", userIds),
    ),
    fetchAll<{ user_id: string; duration: number | null; status: string | null; outcome: string | null; created_at: string }>(() =>
      supabaseAdmin
        .from("call_logs")
        .select("user_id, duration, status, outcome, created_at")
        .in("user_id", userIds),
    ),
  ]);
  return { profiles, roles, companies, calls };
}

export async function fetchEmployeeDetail(employeeId: string) {
  const [user, profile, calls, customStatuses] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(employeeId),
    supabaseAdmin
      .from("profiles")
      .select("display_name, phone_number")
      .eq("user_id", employeeId)
      .maybeSingle(),
    supabaseAdmin
      .from("call_logs")
      .select("id, company_id, direction, duration, status, note, outcome, created_at, companies(name)")
      .eq("user_id", employeeId)
      .order("created_at", { ascending: false })
      .limit(500),
    supabaseAdmin
      .from("custom_statuses")
      .select("id, label, color")
      .eq("user_id", employeeId)
      .order("created_at", { ascending: true }),
  ]);
  const error = user.error ?? profile.error ?? calls.error ?? customStatuses.error;
  if (error) throw new Error(error.message);

  const custom = customStatuses.data ?? [];
  const countActive = async (filter: CompanyFilter) => {
    const { count, error } = await applyCompanyFilter(
      supabaseAdmin
        .from("companies")
        .select("id", { count: "exact", head: true })
        .eq("user_id", employeeId)
        .is("archived_folder_id", null),
      filter,
    );
    if (error) throw new Error(error.message || "Could not count companies");
    return [filter, count ?? 0] as const;
  };
  const filters: CompanyFilter[] = [
    "all",
    ...Constants.public.Enums.company_status,
    ...custom.map((c) => `custom:${c.id}` as const),
  ];

  return {
    employee: {
      id: employeeId,
      email: user.data.user?.email ?? null,
      displayName: profile.data?.display_name ?? null,
      phoneNumber: profile.data?.phone_number ?? null,
    },
    activeCounts: Object.fromEntries(await Promise.all(filters.map(countActive))) as Record<string, number>,
    calls: (calls.data ?? []).map(({ companies, ...c }: any) => ({
      ...c,
      companyName: companies?.name ?? null,
    })),
    customStatuses: custom,
  };
}

type CompanyStatus = (typeof Constants.public.Enums.company_status)[number];
export type CompanyFilter = "all" | CompanyStatus | `custom:${string}`;

function applyCompanyFilter(query: any, filter: CompanyFilter) {
  if (filter === "all") return query;
  if (filter.startsWith("custom:")) return query.eq("custom_status_id", filter.slice(7));
  return query.eq("status", filter).is("custom_status_id", null);
}

const COMPANY_PAGE_SIZE = 50;

/** One page of an employee's companies: active ones first, then archived. */
export async function fetchEmployeeCompanies(input: {
  employeeId: string;
  offset: number;
  filter: CompanyFilter;
  search: string;
}) {
  let query = applyCompanyFilter(
    supabaseAdmin
      .from("companies")
      .select(
        "id,name,status,custom_status_id,phones,email,address,org_number,website,contact_person,notes,last_contact,created_at,updated_at,user_id,status_changed_at,archived_folder_id,researched_at,research_phones:research_raw->phones,known_phones:research_raw->known_phones",
      )
      .eq("user_id", input.employeeId),
    input.filter,
  );
  if (input.search) {
    // Escape LIKE wildcards first, then the quoted PostgREST value.
    const like = input.search.replace(/[\\%_]/g, "\\$&");
    const value = `"%${like.replace(/[\\"]/g, "\\$&")}%"`;
    query = query.or(`name.ilike.${value},org_number.ilike.${value},contact_person.ilike.${value}`);
  }
  const { data, error } = await query
    .order("archived_folder_id", { ascending: true, nullsFirst: true })
    .order("last_contact", { ascending: false, nullsFirst: false })
    .order("id")
    .range(input.offset, input.offset + COMPANY_PAGE_SIZE);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as any[];
  return {
    companies: rows.slice(0, COMPANY_PAGE_SIZE),
    nextOffset: rows.length > COMPANY_PAGE_SIZE ? input.offset + COMPANY_PAGE_SIZE : null,
  };
}

export async function inviteUser(email: string, role: "admin" | "user" = "user") {
  const host = getRequestHost();
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : (getRequestHeader("x-forwarded-proto") || "https");
  const redirectTo = `${proto}://${host}/accept-invite`;

  // If a previous invite to the same email never completed account setup,
  // delete that pending shell user so we can issue a fresh invitation.
  try {
    const pending = (await listAllAuthUsers()).find(
      (u) => u.email?.toLowerCase() === email.toLowerCase() && u.needsPasswordSetup,
    );
    if (pending) {
      await supabaseAdmin.auth.admin.deleteUser(pending.id);
    }
  } catch {
    // best-effort cleanup; fall through to invite call
  }

  const { data: invite, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
    redirectTo,
    data: { needs_password_setup: true, invited_role: role },
  });
  if (error) {
    if ((error as any).status === 422 || /already.*registered|exists/i.test(error.message)) {
      return { ok: false as const, error: "That email is already registered." };
    }
    return { ok: false as const, error: error.message };
  }

  const newUserId = invite.user?.id ?? null;
  if (newUserId && role === "admin") {
    // The handle_new_user_role trigger inserts the default 'user' role.
    // Add the admin role on top so the invitee signs in with full access.
    const { error: roleError } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: newUserId, role: "admin" }, { onConflict: "user_id,role" });
    if (roleError) {
      return { ok: false as const, error: `Invited, but the admin role could not be set: ${roleError.message}` };
    }
  }

  return { ok: true as const, userId: newUserId };
}
