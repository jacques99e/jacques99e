-- RLS policies call this SECURITY DEFINER helper; authenticated users need
-- EXECUTE for those policies to evaluate, while anonymous RPC access stays denied.
REVOKE ALL ON FUNCTION public.user_store_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.user_store_ids() FROM anon;

GRANT EXECUTE ON FUNCTION public.user_store_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_store_ids() TO service_role;
