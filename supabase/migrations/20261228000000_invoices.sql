-- Invoices are shared between admins and team leads. Regular employees have no access.
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('purchase', 'sale', 'other')),
  invoice_number TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  address TEXT,
  org_number TEXT,
  customer_number TEXT,
  your_reference TEXT,
  our_reference TEXT,
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  late_interest NUMERIC(5,2),
  notes TEXT,
  -- [{description, reg_number, chassis_number, model_year, mileage, quantity, unit, unit_price, vat_rate}]
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(14,2) NOT NULL,
  vat NUMERIC(14,2) NOT NULL,
  total NUMERIC(14,2) NOT NULL,
  file_path TEXT,
  file_name TEXT,
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoice_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
  paid_at DATE NOT NULL,
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Our own invoice numbers must be unique; suppliers' numbers may collide with each other.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_sale_number
  ON public.invoices(invoice_number) WHERE category = 'sale';
CREATE INDEX IF NOT EXISTS idx_invoices_date ON public.invoices(invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice ON public.invoice_payments(invoice_id);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoices, public.invoice_payments FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoices, public.invoice_payments TO authenticated;
GRANT ALL ON public.invoices, public.invoice_payments TO service_role;

DROP POLICY IF EXISTS "Managers manage invoices" ON public.invoices;
CREATE POLICY "Managers manage invoices" ON public.invoices FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role));

DROP POLICY IF EXISTS "Managers manage invoice payments" ON public.invoice_payments;
CREATE POLICY "Managers manage invoice payments" ON public.invoice_payments FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role));

DROP TRIGGER IF EXISTS update_invoices_updated_at ON public.invoices;
CREATE TRIGGER update_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO storage.buckets (id, name, public)
VALUES ('invoices', 'invoices', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Managers manage invoice files" ON storage.objects;
CREATE POLICY "Managers manage invoice files" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'invoices' AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role)))
  WITH CHECK (bucket_id = 'invoices' AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'team_lead'::public.app_role)));
