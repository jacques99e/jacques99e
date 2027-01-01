ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS stock_deducted_at TIMESTAMPTZ;

-- Existing synced sales were processed by the previous stock-decrement paths.
-- Mark them to prevent a retry from deducting their stock a second time.
UPDATE public.sales
SET stock_deducted_at = COALESCE(created_at, NOW())
WHERE external_local_id IS NOT NULL
  AND stock_deducted_at IS NULL;

CREATE OR REPLACE FUNCTION public.apply_sale_stock_once(p_sale_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  target_store_id UUID;
  already_deducted_at TIMESTAMPTZ;
BEGIN
  SELECT store_id, stock_deducted_at
  INTO target_store_id, already_deducted_at
  FROM public.sales
  WHERE id = p_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;

  IF already_deducted_at IS NOT NULL THEN
    RETURN FALSE;
  END IF;

  UPDATE public.products AS product
  SET stock = GREATEST(0, product.stock - item_totals.quantity)
  FROM (
    SELECT product_id, SUM(quantity)::INTEGER AS quantity
    FROM public.sale_items
    WHERE sale_id = p_sale_id
      AND product_id IS NOT NULL
    GROUP BY product_id
  ) AS item_totals
  WHERE product.id = item_totals.product_id
    AND product.store_id = target_store_id;

  UPDATE public.sales
  SET stock_deducted_at = NOW()
  WHERE id = p_sale_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_sale_stock_once(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_sale_stock_once(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.apply_sale_stock_once(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_sale_stock_once(UUID) TO service_role;
