-- Align database permissions with the application team roles.

CREATE OR REPLACE FUNCTION public.can_access_health_records(target_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.stores s
    WHERE s.id = target_store_id
      AND (
        s.owner_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.store_members m
          WHERE m.store_id = s.id
            AND m.user_id = auth.uid()
            AND m.role IN ('employee', 'manager')
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_health_patient(target_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.health_patients p
    WHERE p.id = target_patient_id
      AND public.can_access_health_records(p.store_id)
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_health_records(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_health_records(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.can_access_health_records(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_health_records(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_health_records(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.can_access_health_patient(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_health_patient(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.can_access_health_patient(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_health_patient(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_health_patient(uuid) TO service_role;

DROP POLICY IF EXISTS "owners_health_patients" ON public.health_patients;
DROP POLICY IF EXISTS "staff_read_health_patients" ON public.health_patients;
CREATE POLICY "authorized_health_patients"
ON public.health_patients
FOR ALL
USING (public.can_access_health_records(store_id))
WITH CHECK (public.can_access_health_records(store_id));

DROP POLICY IF EXISTS "owners_health_appointments" ON public.health_appointments;
CREATE POLICY "authorized_health_appointments"
ON public.health_appointments
FOR ALL
USING (
  public.can_access_health_records(store_id)
  AND (patient_id IS NULL OR public.can_access_health_patient(patient_id))
)
WITH CHECK (
  public.can_access_health_records(store_id)
  AND (patient_id IS NULL OR public.can_access_health_patient(patient_id))
);

DROP POLICY IF EXISTS "owners_health_prescriptions" ON public.health_prescriptions;
CREATE POLICY "authorized_health_prescriptions"
ON public.health_prescriptions
FOR ALL
USING (
  public.can_access_health_records(store_id)
  AND public.can_access_health_patient(patient_id)
)
WITH CHECK (
  public.can_access_health_records(store_id)
  AND public.can_access_health_patient(patient_id)
);

DROP POLICY IF EXISTS "owners_health_vitals" ON public.health_vitals;
CREATE POLICY "authorized_health_vitals"
ON public.health_vitals
FOR ALL
USING (public.can_access_health_patient(patient_id))
WITH CHECK (public.can_access_health_patient(patient_id));

DROP POLICY IF EXISTS "owners_medication_reminders" ON public.medication_reminders;
CREATE POLICY "authorized_medication_reminders"
ON public.medication_reminders
FOR ALL
USING (public.can_access_health_patient(patient_id))
WITH CHECK (public.can_access_health_patient(patient_id));

DROP POLICY IF EXISTS "staff_insert_sales" ON public.sales;
CREATE POLICY "staff_insert_sales"
ON public.sales
FOR INSERT
WITH CHECK (public.can_write_store_data(store_id));

DROP POLICY IF EXISTS "staff_update_sales" ON public.sales;
CREATE POLICY "staff_update_sales"
ON public.sales
FOR UPDATE
USING (public.can_write_store_data(store_id))
WITH CHECK (public.can_write_store_data(store_id));

DROP POLICY IF EXISTS "staff_insert_sale_items" ON public.sale_items;
CREATE POLICY "staff_insert_sale_items"
ON public.sale_items
FOR INSERT
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.id = sale_id
      AND public.can_write_store_data(s.store_id)
  )
);

DROP POLICY IF EXISTS "staff_delete_sale_items" ON public.sale_items;
CREATE POLICY "staff_delete_sale_items"
ON public.sale_items
FOR DELETE
USING (
  EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.id = sale_id
      AND public.can_write_store_data(s.store_id)
  )
);
