BEGIN;

-- Only signed-in people with access can open the files. Public links stop working.
UPDATE storage.buckets SET public = false WHERE id = 'documents';

-- An employee can open a file that was shared with them.
-- "storage.objects.name" must be written out: a bare "name" means the document's title here.
DROP POLICY IF EXISTS "Users read shared documents" ON storage.objects;
CREATE POLICY "Users read shared documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND EXISTS (
      SELECT 1
      FROM public.document_shares ds
      JOIN public.shared_documents sd ON sd.id = ds.document_id
      WHERE ds.employee_id = auth.uid()
        AND sd.storage_path = storage.objects.name
    )
  );

-- Everyone can always open the files they uploaded themselves.
DROP POLICY IF EXISTS "Users read own documents" ON storage.objects;
CREATE POLICY "Users read own documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND (storage.foldername(storage.objects.name))[1] = auth.uid()::text);

-- On a share, only the import date can change. Otherwise it could be pointed at another document.
REVOKE UPDATE ON public.document_shares FROM anon, authenticated;
GRANT UPDATE (imported_at) ON public.document_shares TO authenticated;

-- Left over from an earlier attempt; nothing uses it.
DROP FUNCTION IF EXISTS public.get_shared_document_url(TEXT);

COMMIT;

SELECT
  (SELECT CASE WHEN public THEN 'PUBLIC' ELSE 'PRIVATE' END FROM storage.buckets WHERE id = 'documents') AS documents_bucket,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
     AND policyname = 'Users read shared documents' AND qual LIKE '%objects.name%') AS sharing_rule_ok;
