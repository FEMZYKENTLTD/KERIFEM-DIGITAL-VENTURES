CREATE OR REPLACE FUNCTION public.enquiry_metrics()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH counts AS (
    SELECT payload->>'service' AS service,
           coalesce(nullif(payload->>'budget', ''), 'Not provided') AS budget,
           coalesce(workflow_status, 'pending') AS workflow_status,
           (created_at AT TIME ZONE 'Africa/Lagos')::date AS day,
           date_trunc('month', created_at AT TIME ZONE 'Africa/Lagos')::date AS month
    FROM public.enquiries
    WHERE deleted_at IS NULL
  ), days AS (
    SELECT (timezone('Africa/Lagos', now()))::date - n AS day
    FROM generate_series(29, 0, -1) AS n
  ), months AS (
    SELECT (date_trunc('month', timezone('Africa/Lagos', now())) - (n * INTERVAL '1 month'))::date AS month
    FROM generate_series(11, 0, -1) AS n
  )
  SELECT jsonb_build_object(
    'services', (SELECT coalesce(jsonb_object_agg(service, n), '{}'::jsonb) FROM (SELECT service, count(*) n FROM counts WHERE service IS NOT NULL GROUP BY service) s),
    'budgets', (SELECT coalesce(jsonb_object_agg(budget, n), '{}'::jsonb) FROM (SELECT budget, count(*) n FROM counts GROUP BY budget) b),
    'orders', (SELECT coalesce(jsonb_object_agg(workflow_status, n), '{}'::jsonb) FROM (SELECT workflow_status, count(*) n FROM counts GROUP BY workflow_status) o),
    'days', (SELECT jsonb_agg(jsonb_build_object('day', days.day, 'count', coalesce(d.n, 0)) ORDER BY days.day) FROM days LEFT JOIN (SELECT day, count(*) n FROM counts WHERE day >= (timezone('Africa/Lagos', now()))::date - 29 GROUP BY day) d USING (day)),
    'months', (
      SELECT jsonb_agg(jsonb_build_object(
        'month', months.month,
        'count', coalesce(m.total, 0),
        'pending', coalesce(m.pending, 0),
        'completed', coalesce(m.completed, 0),
        'cancelled', coalesce(m.cancelled, 0)
      ) ORDER BY months.month)
      FROM months
      LEFT JOIN (
        SELECT month,
               count(*)::int AS total,
               count(*) FILTER (WHERE workflow_status = 'pending')::int AS pending,
               count(*) FILTER (WHERE workflow_status = 'completed')::int AS completed,
               count(*) FILTER (WHERE workflow_status = 'cancelled')::int AS cancelled
        FROM counts
        WHERE month >= (date_trunc('month', timezone('Africa/Lagos', now())) - INTERVAL '11 months')::date
        GROUP BY month
      ) m USING (month)
    )
  );
$$;
REVOKE ALL ON FUNCTION public.enquiry_metrics() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enquiry_metrics() TO service_role;
