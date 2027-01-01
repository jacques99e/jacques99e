ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS country_code TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stores_country_code_check'
      AND conrelid = 'public.stores'::regclass
  ) THEN
    ALTER TABLE public.stores
      ADD CONSTRAINT stores_country_code_check
      CHECK (country_code IS NULL OR country_code IN ('TG', 'BJ'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_stores_country_code
  ON public.stores(country_code)
  WHERE country_code IS NOT NULL;
