INSERT INTO public.store_modules (store_id, module_id, enabled)
SELECT s.id, mod.module_id, true
FROM public.stores s
LEFT JOIN public.profiles p ON p.id = s.owner_id
CROSS JOIN LATERAL (
  SELECT DISTINCT src.x AS module_id
  FROM (
    SELECT unnest(COALESCE(s.modules, ARRAY['commerce']::text[])) AS x
    UNION ALL
    SELECT jsonb_array_elements_text(
      CASE
        WHEN jsonb_typeof(COALESCE(p.active_modules, '[]'::jsonb)) = 'array'
          THEN COALESCE(p.active_modules, '[]'::jsonb)
        ELSE '[]'::jsonb
      END
    )
  ) src
  WHERE src.x IN ('commerce', 'blockchain', 'agriculture', 'health', 'logistics', 'education')
) mod
WHERE NOT EXISTS (
  SELECT 1 FROM public.store_modules sm
  WHERE sm.store_id = s.id AND sm.module_id = mod.module_id AND sm.enabled = true
)
ON CONFLICT (store_id, module_id) DO UPDATE SET enabled = true;
