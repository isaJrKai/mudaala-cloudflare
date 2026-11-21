-- Restore the restricted Worker role's RLS access for tables added after
-- the original runtime-role migration. Keep direct Supabase API roles denied.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['EmailAuthChallenge', 'ListingVariant'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime',
      table_name
    );

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = table_name
        AND policyname = 'deny_direct_api_clients'
    ) THEN
      EXECUTE format(
        'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
        table_name
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = table_name
        AND policyname = 'mudaala_runtime_access'
    ) THEN
      EXECUTE format(
        'CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',
        table_name
      );
    END IF;
  END LOOP;
END
$$;
