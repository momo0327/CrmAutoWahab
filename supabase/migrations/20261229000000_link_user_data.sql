-- Links calendar entries, archive folders and email categories to their owner (and company), so they
-- are removed together with it. Leftovers that point to deleted accounts or companies are removed first.
-- All of it runs as one unit: if any step fails, nothing changes.
BEGIN;

DELETE FROM public.scheduled_calls s
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = s.user_id)
   OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = s.company_id);
DELETE FROM public.archive_folders f
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = f.user_id);
DELETE FROM public.email_categories e
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = e.user_id);

ALTER TABLE public.scheduled_calls
  ADD CONSTRAINT scheduled_calls_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD CONSTRAINT scheduled_calls_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
ALTER TABLE public.archive_folders
  ADD CONSTRAINT archive_folders_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.email_categories
  ADD CONSTRAINT email_categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

COMMIT;
