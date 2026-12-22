ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS workflow_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.enquiries DROP CONSTRAINT IF EXISTS enquiries_workflow_status_check;
ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_workflow_status_check CHECK (workflow_status IN ('pending', 'completed', 'cancelled'));
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS enquiries_deleted_at_idx ON public.enquiries (deleted_at);
CREATE INDEX IF NOT EXISTS enquiries_workflow_status_idx ON public.enquiries (workflow_status);
CREATE OR REPLACE FUNCTION public.enquiry_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH counts AS (
    SELECT payload->>'service' AS service,
           coalesce(nullif(payload->>'budget', ''), 'Not provided') AS budget,
           (created_at AT TIME ZONE 'UTC')::date AS day
    FROM public.enquiries
    WHERE deleted_at IS NULL
  ), days AS (
    SELECT (now() AT TIME ZONE 'UTC')::date - n AS day
    FROM generate_series(29, 0, -1) AS n
  )
  SELECT jsonb_build_object(
    'services', (SELECT coalesce(jsonb_object_agg(service, n), '{}'::jsonb) FROM (SELECT service, count(*) n FROM counts WHERE service IS NOT NULL GROUP BY service) s),
    'budgets', (SELECT coalesce(jsonb_object_agg(budget, n), '{}'::jsonb) FROM (SELECT budget, count(*) n FROM counts GROUP BY budget) b),
    'days', (SELECT jsonb_agg(jsonb_build_object('day', days.day, 'count', coalesce(d.n, 0)) ORDER BY days.day) FROM days LEFT JOIN (SELECT day, count(*) n FROM counts WHERE day >= (now() AT TIME ZONE 'UTC')::date - 29 GROUP BY day) d USING (day))
  );
$$;
REVOKE ALL ON FUNCTION public.enquiry_metrics() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enquiry_metrics() TO service_role;
