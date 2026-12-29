-- Shared Documents system
-- Team leads upload Excel/CSV documents and share them with specific employees.
-- Employees see shared documents and can "import" them (marks as imported).

-- Storage bucket for documents (created via Supabase dashboard or here as a policy stub)
-- The actual bucket must be created in Supabase Storage dashboard named "documents".
-- Files stored at: documents/{uploader_user_id}/{filename}

-- Main documents table (owned by the uploader, typically a team lead or admin)
CREATE TABLE IF NOT EXISTS public.shared_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size BIGINT,
  mime_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.shared_documents ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.shared_documents TO authenticated;
GRANT ALL ON public.shared_documents TO service_role;

-- Uploaders can manage their own documents
DROP POLICY IF EXISTS "Uploaders manage own documents" ON public.shared_documents;
CREATE POLICY "Uploaders manage own documents" ON public.shared_documents
  FOR ALL USING (auth.uid() = uploader_id) WITH CHECK (auth.uid() = uploader_id);

-- Admins and team leads can read all documents (to see the full library)
DROP POLICY IF EXISTS "Admins read all documents" ON public.shared_documents;
CREATE POLICY "Admins read all documents" ON public.shared_documents
  FOR SELECT USING (
    has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'team_lead'::app_role)
  );

-- Document shares join table: which employee gets which document, and their import status
CREATE TABLE IF NOT EXISTS public.document_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.shared_documents(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  imported_at TIMESTAMPTZ,
  UNIQUE (document_id, employee_id)
);

ALTER TABLE public.document_shares ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE, UPDATE ON public.document_shares TO authenticated;
GRANT ALL ON public.document_shares TO service_role;

-- Team leads / admins can share documents and see all shares
DROP POLICY IF EXISTS "Team leads manage shares" ON public.document_shares;
CREATE POLICY "Team leads manage shares" ON public.document_shares
  FOR ALL USING (
    has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'team_lead'::app_role)
  ) WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'team_lead'::app_role)
  );

-- Employees can read and update their own shares (to mark imported)
DROP POLICY IF EXISTS "Employees read own shares" ON public.document_shares;
CREATE POLICY "Employees read own shares" ON public.document_shares
  FOR SELECT USING (auth.uid() = employee_id);

DROP POLICY IF EXISTS "Employees update own shares" ON public.document_shares;
CREATE POLICY "Employees update own shares" ON public.document_shares
  FOR UPDATE USING (auth.uid() = employee_id) WITH CHECK (auth.uid() = employee_id);

-- Employees can read documents shared with them (via document_shares)
DROP POLICY IF EXISTS "Employees read shared documents" ON public.shared_documents;
CREATE POLICY "Employees read shared documents" ON public.shared_documents
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.document_shares ds
      WHERE ds.document_id = public.shared_documents.id AND ds.employee_id = auth.uid()
    )
  );

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_document_shares_document ON public.document_shares(document_id);
CREATE INDEX IF NOT EXISTS idx_document_shares_employee ON public.document_shares(employee_id);
CREATE INDEX IF NOT EXISTS idx_shared_documents_uploader ON public.shared_documents(uploader_id, created_at DESC);
