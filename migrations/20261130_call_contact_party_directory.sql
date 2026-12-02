BEGIN;

-- Page-only roster. The Add Call lookup keeps its separate, stricter contract.
CREATE OR REPLACE FUNCTION public.call_contact_party_directory(
  p_tenant uuid, p_viewer uuid, p_admin boolean, p_branches text[],
  p_search text, p_limit integer, p_offset integer
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH eligible AS MATERIALIZED (
    SELECT p.id, p.tenant_id, p.party_universal_code AS code, p.firm_name AS name, p.primary_mobile AS mobile,
      branch.value AS branch, meta.value AS metadata
    FROM public.party_master p
    CROSS JOIN LATERAL (SELECT public.call_contact_party_meta(p.business_nature) AS value) meta
    CROSS JOIN LATERAL (
      SELECT coalesce(nullif(trim(to_jsonb(p)->>'our_company'), ''), trim(meta.value->>'our_company')) AS value
    ) branch
    WHERE p.tenant_id = p_tenant
      AND lower(p.party_status) = 'active'
      AND lower(coalesce(meta.value->>'activation_status', 'active')) = 'active'
      AND lower(coalesce(meta.value #>> '{operational_status,status}', 'active')) = 'active'
      AND p.onboarding_stage = 'S08_Party_Activation'
      AND meta.value #>> '{stage_audit,s07,completed}' = 'true'
      AND meta.value #>> '{stage_audit,s07,status}' = 'CONFIRM'
      AND meta.value #>> '{stages,s07}' = 'true'
      AND meta.value #>> '{stage_audit,s08,completed}' = 'true'
      AND meta.value #>> '{stage_audit,s08,status}' = 'CONFIRM'
      AND meta.value #>> '{stages,s08}' = 'true'
      AND lower(branch.value) = ANY(p_branches)
  ), assignments AS MATERIALIZED (
    SELECT DISTINCT p.id AS party_id, r.user_id,
      coalesce(nullif(trim(r.emp_name), ''), 'Team member') AS name, a.role_in_party AS role
    FROM eligible p
    JOIN public.party_team_assignments a
      ON a.tenant_id = p.tenant_id AND a.party_id = p.id AND lower(a.status) = 'active'
    LEFT JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = a.employee_id
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.metadata->'team_assignments') = 'array'
        THEN p.metadata->'team_assignments' ELSE '[]'::jsonb END
    ) saved(value)
    CROSS JOIN LATERAL (
      SELECT CASE WHEN saved.value->>'employee_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (saved.value->>'employee_id')::uuid END AS id
    ) identity
    -- Older assignments kept user_roles.user_id in the confirmed S07 entry
    -- and left the employees foreign key blank. Verify the exact ID and role.
    JOIN public.user_roles r ON r.tenant_id = p.tenant_id
      AND r.user_id = CASE WHEN a.employee_id IS NULL THEN identity.id ELSE e.user_id END
    WHERE lower(trim(saved.value->>'role_in_party')) = lower(trim(a.role_in_party))
      AND (a.employee_id IS NULL OR identity.id IN (a.employee_id, r.user_id))
      AND r.is_approved IS DISTINCT FROM false
      AND lower(coalesce(nullif(trim(r.emp_status::text), ''), r.status::text, ''))
        NOT IN ('inactive', 'suspended', 'blocked', 'deleted', 'trash', 'terminated', 'resigned')
      AND (p_admin IS TRUE OR r.user_id = p_viewer)
  ), teams AS (
    SELECT a.party_id,
      jsonb_agg(jsonb_build_object('name', a.name, 'role', a.role) ORDER BY a.role, a.name, a.user_id) AS team,
      string_agg(concat_ws(' ', a.name, a.role), ' ' ORDER BY a.role, a.name) AS search_text
    FROM assignments a
    GROUP BY a.party_id
  ), matching AS MATERIALIZED (
    SELECT p.id, p.code, p.name, p.mobile, p.branch, t.team,
      nullif(p.metadata->>'biz_alt_no_1', '') AS saved_alternate
    FROM eligible p
    JOIN teams t ON t.party_id = p.id
    WHERE coalesce(p_search, '') = ''
      OR strpos(lower(concat_ws(' ', p.name, p.code, t.search_text)), lower(p_search)) > 0
  ), page AS (
    SELECT * FROM matching ORDER BY name, id
    LIMIT greatest(1, least(1000, p_limit)) OFFSET greatest(0, p_offset)
  ), rows AS (
    SELECT p.id, p.code, p.name, p.mobile, p.branch, p.team,
      coalesce(p.saved_alternate,
        (SELECT candidate.phone
         FROM public.party_contacts pc
         CROSS JOIN LATERAL (
           SELECT coalesce(nullif(pc.alternate_mobile, ''), nullif(pc.primary_mobile, ''), nullif(pc.mobile_no, '')) AS phone
         ) candidate
         WHERE pc.party_id = p.id AND lower(coalesce(pc.status, 'active')) = 'active'
           AND candidate.phone IS NOT NULL AND candidate.phone IS DISTINCT FROM p.mobile
         ORDER BY pc.is_primary DESC NULLS LAST, pc.created_at, pc.id LIMIT 1)
      ) AS alternate
    FROM page p
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'items',
    coalesce((SELECT jsonb_agg(to_jsonb(row) ORDER BY row.name, row.id) FROM rows row), '[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.call_contact_party_directory(uuid, uuid, boolean, text[], text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contact_party_directory(uuid, uuid, boolean, text[], text, integer, integer)
  TO service_role;

COMMIT;
