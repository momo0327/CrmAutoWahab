BEGIN;

-- Everything shared with the signed-in user, with the name of the person who shared it.
-- Runs with its own access, because employees cannot read other people's profiles.
-- It only ever returns the caller's own shares.
CREATE OR REPLACE FUNCTION public.received_documents()
RETURNS TABLE (
  id UUID, shared_at TIMESTAMPTZ, imported_at TIMESTAMPTZ,
  name TEXT, storage_path TEXT, file_size BIGINT, shared_by_name TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT ds.id, ds.shared_at, ds.imported_at, sd.name, sd.storage_path, sd.file_size,
    (SELECT COALESCE(NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), ''), NULLIF(split_part(p.display_name, '@', 1), ''))
     FROM public.profiles p WHERE p.user_id = ds.shared_by LIMIT 1)
  FROM public.document_shares ds
  JOIN public.shared_documents sd ON sd.id = ds.document_id
  WHERE ds.employee_id = auth.uid()
  ORDER BY ds.shared_at DESC;
$$;
REVOKE ALL ON FUNCTION public.received_documents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.received_documents() TO authenticated;

-- The file itself: allowed for the people it was shared with.
CREATE OR REPLACE FUNCTION public.document_shared_with_me(path TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.document_shares ds
    JOIN public.shared_documents sd ON sd.id = ds.document_id
    WHERE ds.employee_id = auth.uid() AND sd.storage_path = path
  );
$$;
REVOKE ALL ON FUNCTION public.document_shared_with_me(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.document_shared_with_me(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Users read shared documents" ON storage.objects;
CREATE POLICY "Users read shared documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND public.document_shared_with_me(storage.objects.name));

-- Marking a document as imported.
DROP POLICY IF EXISTS "Employees read own shares" ON public.document_shares;
CREATE POLICY "Employees read own shares" ON public.document_shares
  FOR SELECT TO authenticated USING (auth.uid() = employee_id);
DROP POLICY IF EXISTS "Employees update own shares" ON public.document_shares;
CREATE POLICY "Employees update own shares" ON public.document_shares
  FOR UPDATE TO authenticated USING (auth.uid() = employee_id) WITH CHECK (auth.uid() = employee_id);

-- Live updates, so the notification comes straight away.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'document_shares'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.document_shares;
  END IF;
END $$;

COMMIT;

-- Makes the new functions available to the CRM straight away.
NOTIFY pgrst, 'reload schema';

SELECT
  (SELECT count(*) FROM pg_proc WHERE proname IN ('received_documents', 'document_shared_with_me')) AS functions_ok,
  (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'document_shares') AS live_updates_ok,
  (SELECT CASE WHEN public THEN 'PUBLIC' ELSE 'PRIVATE' END FROM storage.buckets WHERE id = 'documents') AS documents_bucket;
