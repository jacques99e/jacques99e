CREATE TABLE IF NOT EXISTS public.whatsapp_assistant_threads (
  phone text PRIMARY KEY,
  mode text NOT NULL DEFAULT 'bot',
  name text,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  merchant jsonb,
  referral jsonb,
  last_human_at timestamptz,
  seen_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_assistant_threads ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.whatsapp_assistant_threads IS
  'Fils WhatsApp Cloud API — lecture/écriture uniquement via SUPABASE_SERVICE_ROLE_KEY';
