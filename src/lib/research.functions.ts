import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { researchCompany } from "@/server/research.server";

const inputSchema = z.object({ companyId: z.string().uuid() });

export const deleteAllCompaniesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { error, count } = await supabase
      .from("companies")
      .delete({ count: "exact" })
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true, deleted: count ?? 0 };
  });

export const deleteCompaniesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const CHUNK = 1000;
    let deleted = 0;
    for (let i = 0; i < data.ids.length; i += CHUNK) {
      const chunk = data.ids.slice(i, i + CHUNK);
      const { error, count } = await supabase
        .from("companies")
        .delete({ count: "exact" })
        .eq("user_id", userId)
        .in("id", chunk);
      if (error) throw new Error(error.message);
      deleted += count ?? 0;
    }
    return { ok: true, deleted };
  });

export const researchCompanyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => inputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: company, error } = await supabase
      .from("companies")
      .select("id,name,org_number,phones,contact_person,address,vehicles,trucks_info,fleet_size,research_raw")
      .eq("id", data.companyId)
      .single();
    if (error || !company) throw new Error("Company not found");

    try {
      const result = await researchCompany(company.name, company.org_number);
      // Research must never remove what someone typed in, or good data when a page cannot be read.
      const previous = (company.research_raw ?? {}) as { phones?: string[]; contact_person?: string };
      const manualPhones = company.phones.filter((p) => !previous.phones?.includes(p));
      const phones = result.phones.length
        ? [...new Set([...manualPhones, ...result.phones])]
        : company.phones;
      const contactIsManual = !!company.contact_person && company.contact_person !== previous.contact_person;
      const foundVehicles = result.vehicles.length > 0;
      const { error: upErr } = await supabase
        .from("companies")
        .update({
          phones,
          trucks_info: result.trucks_info ?? company.trucks_info,
          fleet_size: result.fleet_size ?? company.fleet_size,
          contact_person: contactIsManual ? company.contact_person : (result.contact_person ?? company.contact_person),
          address: result.address ?? company.address,
          vehicles: foundVehicles ? (result.vehicles as any) : company.vehicles,
          research_raw: {
            sources: result.sources,
            debug: result.debug,
            phones: result.phones.length ? result.phones : (previous.phones ?? []),
            contact_person: result.contact_person ?? previous.contact_person,
            fordonMd: result.fordonMd,
          } as any,
          researched_at: new Date().toISOString(),
        })
        .eq("id", data.companyId);
      if (upErr) throw upErr;
      return { ok: true, result };
    } catch (e: any) {
      console.error("research failed", e);
      return { ok: false, error: e.message ?? "Research failed" };
    }
  });
