-- Supabase exposes the public schema through its Data API to anyone holding the project's public (anon) key.
-- The app only reaches the database through Prisma as the table owner, which row-level security doesn't restrict.
-- Turning RLS on with no policies closes the Data API to every table. New tables need the same line.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
