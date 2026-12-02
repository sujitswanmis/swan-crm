BEGIN;

-- Contact List filters compare only the displayed phone suffix.
CREATE OR REPLACE FUNCTION public.call_contacts_phone_suffix(p_phone text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT CASE WHEN trim(p_phone) ~ '^[+]?[0-9[:space:]().-]+$' AND length(digits) BETWEEN 7 AND 15
    THEN right(digits, 4) END
  FROM (SELECT regexp_replace(p_phone, '[^0-9]', '', 'g') AS digits) normalized;
$$;

CREATE OR REPLACE FUNCTION public.call_contacts_column_filter_matches(p_rules jsonb, p_match text, p_values jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  WITH evaluated AS (
    SELECT rule.value->>'condition' AS condition,
      EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(coalesce(p_values->rule.key, '[]'::jsonb)) field(value)
        WHERE nullif(trim(field.value), '') IS NOT NULL
          AND CASE rule.value->>'condition'
            WHEN 'contains' THEN strpos(lower(trim(field.value)), lower(rule.value->>'value')) > 0
            WHEN 'start_with' THEN strpos(lower(trim(field.value)), lower(rule.value->>'value')) = 1
            WHEN 'equal' THEN lower(trim(field.value)) = lower(rule.value->>'value')
            WHEN 'not_equal' THEN lower(trim(field.value)) = lower(rule.value->>'value')
            ELSE false
          END
      ) AS matched
    FROM jsonb_each(p_rules) rule
  ), results AS (
    SELECT CASE WHEN condition = 'not_equal' THEN NOT matched ELSE matched END AS passes FROM evaluated
  )
  SELECT coalesce(CASE WHEN p_match = 'OR' THEN bool_or(passes) ELSE bool_and(passes) END, true) FROM results;
$$;

-- Page-only filtered reads retain the existing directory access predicates.

CREATE OR REPLACE FUNCTION public.call_contacts_read_filtered(
  p_tenant uuid, p_actor uuid, p_admin boolean, p_codes text[], p_unscoped boolean,
  p_scope text, p_group uuid, p_contact uuid, p_archived boolean,
  p_search text, p_limit integer, p_offset integer,
  p_rules jsonb, p_match text, p_branch_values jsonb
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH visible_groups AS MATERIALIZED (
    SELECT g.*, (p_admin OR coalesce(a.can_manage, false)) AS can_manage
    FROM public.call_contact_groups g
    LEFT JOIN public.call_contact_group_access a
      ON a.tenant_id = g.tenant_id AND a.group_id = g.id AND a.user_id = p_actor
    WHERE g.tenant_id = p_tenant AND g.scope = p_scope
      AND (g.branch_code = ANY(p_codes) OR (g.branch_code IS NULL AND (p_unscoped OR g.scope = 'private')))
      AND ((g.scope = 'private' AND g.owner_user_id = p_actor)
        OR (g.scope = 'shared' AND (p_admin OR (g.archived_at IS NULL AND (g.audience = 'branch' OR a.user_id IS NOT NULL)))))
  ), candidates AS MATERIALIZED (
    SELECT c.id, c.name, c.mobile, c.alternate, c.revision, c.archived_at, c.scope,
      coalesce(v.branch_code, c.branch_code) AS branch_code, v.id AS group_id, v.name AS group_name,
      coalesce(v.can_manage, false) AS can_manage, c.details, l.custom_values,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', pg.id, 'name', pg.name) ORDER BY pg.name)
        FROM public.call_contact_group_links gl JOIN visible_groups pg ON pg.id = gl.group_id
        WHERE gl.tenant_id = c.tenant_id AND gl.contact_id = c.id AND pg.archived_at IS NULL), '[]'::jsonb) AS groups
    FROM public.call_contacts c
    LEFT JOIN public.call_contact_group_links l ON l.tenant_id = c.tenant_id AND l.contact_id = c.id
      AND (p_scope = 'shared' OR p_group IS NOT NULL) AND (p_group IS NULL OR l.group_id = p_group)
    LEFT JOIN visible_groups v ON v.id = l.group_id AND v.archived_at IS NULL
    WHERE c.tenant_id = p_tenant AND c.scope = p_scope AND (p_contact IS NULL OR c.id = p_contact)
      AND (p_archived = (c.archived_at IS NOT NULL))
      AND ((c.scope = 'private' AND c.owner_user_id = p_actor AND
           (c.branch_code = ANY(p_codes) OR (c.branch_code IS NULL AND p_unscoped))
           AND (p_group IS NULL OR v.id IS NOT NULL))
        OR (c.scope = 'shared' AND v.id IS NOT NULL))
      AND (p_search = '' OR strpos(lower(concat_ws(' ', c.name, c.details->>'department',
        c.details->>'designation', c.details->>'locations', v.name)), lower(p_search)) > 0
        OR EXISTS (SELECT 1 FROM public.call_contact_group_links gl JOIN visible_groups vg ON vg.id = gl.group_id
          WHERE gl.tenant_id = c.tenant_id AND gl.contact_id = c.id AND vg.archived_at IS NULL
            AND strpos(lower(vg.name), lower(p_search)) > 0))
  ), filtered AS MATERIALIZED (
    SELECT c.*
    FROM candidates c
    WHERE public.call_contacts_column_filter_matches(p_rules, p_match, jsonb_build_object(
      'name', jsonb_build_array(c.name),
      'number', jsonb_build_array(public.call_contacts_phone_suffix(c.mobile), public.call_contacts_phone_suffix(c.alternate)),
      'department', jsonb_build_array(c.details->>'department'),
      'designation', jsonb_build_array(c.details->>'designation'),
      'group', CASE WHEN nullif(c.group_name, '') IS NOT NULL THEN jsonb_build_array(c.group_name)
        ELSE coalesce((SELECT jsonb_agg(g.value->>'name') FROM jsonb_array_elements(c.groups) g(value)), '[]'::jsonb) END,
      'branch', coalesce(p_branch_values->c.branch_code, '[]'::jsonb)
    ))
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtered),
    'items', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name, r.id, r.group_id)
      FROM (SELECT * FROM filtered ORDER BY name, id, group_id
        LIMIT greatest(1, least(1000, p_limit)) OFFSET greatest(0, p_offset)) r), '[]'::jsonb),
    'groups', coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'branch_code', g.branch_code,
      'audience', g.audience, 'revision', g.revision, 'archived_at', g.archived_at, 'can_manage', g.can_manage,
      'can_edit_owned', g.scope = 'private' AND g.owner_user_id = p_actor) ORDER BY g.name) FROM visible_groups g), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.call_contact_party_directory_filtered(
  p_tenant uuid, p_viewer uuid, p_admin boolean, p_branches text[],
  p_search text, p_limit integer, p_offset integer,
  p_rules jsonb, p_match text, p_branch_values jsonb
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH matching AS MATERIALIZED (
    SELECT p.id, p.tenant_id, p.party_universal_code AS code, p.firm_name AS name,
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
      AND (coalesce(p_search, '') = '' OR strpos(lower(concat_ws(' ', p.firm_name, p.party_universal_code)), lower(p_search)) > 0)
      AND EXISTS (
        SELECT 1
        FROM public.party_team_assignments a
        LEFT JOIN public.employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(meta.value->'team_assignments') = 'array'
            THEN meta.value->'team_assignments' ELSE '[]'::jsonb END
        ) saved(value)
        CROSS JOIN LATERAL (
          SELECT CASE WHEN saved.value->>'employee_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (saved.value->>'employee_id')::uuid END AS id
        ) identity
        JOIN public.user_roles r ON r.tenant_id = a.tenant_id
          AND r.user_id = CASE WHEN a.employee_id IS NULL THEN identity.id ELSE e.user_id END
        WHERE a.tenant_id = p.tenant_id AND a.party_id = p.id AND lower(a.status) = 'active'
          AND lower(trim(saved.value->>'role_in_party')) = lower(trim(a.role_in_party))
          AND (a.employee_id IS NULL OR identity.id IN (a.employee_id, r.user_id))
          AND r.is_approved IS DISTINCT FROM false
          AND lower(coalesce(nullif(trim(r.emp_status::text), ''), r.status::text, ''))
            NOT IN ('inactive', 'suspended', 'blocked', 'deleted', 'trash', 'terminated', 'resigned')
          AND (p_admin IS TRUE OR r.user_id = p_viewer)
    )
  ), candidate_page AS (
    SELECT * FROM matching ORDER BY name, id
    LIMIT CASE WHEN p_rules = '{}'::jsonb THEN greatest(1, least(1000, p_limit)) END
    OFFSET CASE WHEN p_rules = '{}'::jsonb THEN greatest(0, p_offset) ELSE 0 END
  ), rows AS (
    SELECT p.id, p.code, p.name, p.branch, phones.value AS phones,
      coalesce(nullif(trim(row_data.value->>'contact_person_name_1'), ''),
        nullif(trim(p.metadata->>'contact_person_name_1'), ''), nullif(trim(primary_contact.contact_name), '')) AS cp1_name,
      coalesce(nullif(trim(row_data.value->>'contact_person_name_2'), ''),
        nullif(trim(p.metadata->>'contact_person_name_2'), '')) AS cp2_name,
      coalesce(nullif(trim(row_data.value->>'billing_route_type'), ''),
        nullif(trim(p.metadata->>'billing_route_type'), '')) AS billing_route,
      CASE lower(coalesce(nullif(trim(row_data.value->>'party_type'), ''), trim(p.metadata->>'party_type')))
        WHEN 'distributor' THEN 'Top Regional Hub'
        WHEN 'dealer' THEN parent_names.distributor
        ELSE coalesce(parent_names.dealer, parent_names.distributor)
      END AS party_hub,
      coalesce(nullif(trim(row_data.value->>'state_name'), ''), nullif(trim(p.metadata->>'state_name'), ''),
        nullif(trim(address.state_name), '')) AS state,
      coalesce(nullif(trim(row_data.value->>'district_name'), ''), nullif(trim(p.metadata->>'district_name'), ''),
        nullif(trim(address.district_name), '')) AS district,
      coalesce(nullif(p.metadata #> '{territory,market_coverage_area}', 'null'::jsonb),
        to_jsonb(territory.market_coverage_area)) AS market_coverage_areas
    FROM candidate_page p
    JOIN public.party_master pm ON pm.tenant_id = p.tenant_id AND pm.id = p.id
    CROSS JOIN LATERAL (SELECT to_jsonb(pm) AS value) row_data
    CROSS JOIN LATERAL (
      SELECT coalesce(nullif(trim(row_data.value->>'parent_distributor_id'), ''),
          nullif(trim(p.metadata->>'parent_distributor_id'), '')) AS distributor,
        coalesce(nullif(trim(row_data.value->>'parent_dealer_id'), ''),
          nullif(trim(p.metadata->>'parent_dealer_id'), '')) AS dealer
    ) links
    LEFT JOIN public.party_master distributor ON distributor.tenant_id = p.tenant_id AND distributor.id <> p.id
      AND distributor.id = CASE WHEN links.distributor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN links.distributor::uuid END
    LEFT JOIN public.party_master dealer ON dealer.tenant_id = p.tenant_id AND dealer.id <> p.id
      AND dealer.id = CASE WHEN links.dealer ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN links.dealer::uuid END
    CROSS JOIN LATERAL (
      SELECT coalesce(nullif(trim(distributor.firm_name), ''),
          CASE WHEN links.distributor IS NULL THEN nullif(trim(p.metadata->>'parent_distributor_name'), '') END) AS distributor,
        coalesce(nullif(trim(dealer.firm_name), ''),
          CASE WHEN links.dealer IS NULL THEN nullif(trim(p.metadata->>'parent_dealer_name'), '') END) AS dealer
    ) parent_names
    LEFT JOIN LATERAL (
      SELECT a.state_name, a.district_name
      FROM public.party_addresses a
      WHERE a.party_id = p.id AND lower(coalesce(a.status, 'active')) = 'active'
      ORDER BY a.is_primary DESC NULLS LAST, a.created_at, a.id LIMIT 1
    ) address ON true
    LEFT JOIN LATERAL (
      SELECT allocation.market_coverage_area
      FROM public.party_territory_allocations allocation
      WHERE allocation.tenant_id = p.tenant_id AND allocation.party_id = p.id
        AND lower(coalesce(allocation.territory_status, 'active')) = 'active'
        AND nullif(p.metadata #> '{territory,market_coverage_area}', 'null'::jsonb) IS NULL
      ORDER BY allocation.effective_date DESC NULLS LAST, allocation.created_at DESC, allocation.id LIMIT 1
    ) territory ON true
    LEFT JOIN LATERAL (
      SELECT c.primary_mobile, c.alternate_mobile, c.contact_name
      FROM public.party_contacts c
      WHERE c.party_id = p.id AND c.is_primary IS TRUE AND lower(coalesce(c.status, 'active')) = 'active'
      ORDER BY c.created_at, c.id LIMIT 1
    ) primary_contact ON true
    LEFT JOIN LATERAL (
      SELECT c.primary_mobile, c.alternate_mobile
      FROM public.party_contacts c
      WHERE c.party_id = p.id AND c.is_primary IS FALSE AND lower(coalesce(c.status, 'active')) = 'active'
        AND lower(trim(c.contact_name)) = lower(coalesce(nullif(trim(row_data.value->>'contact_person_name_2'), ''),
          nullif(trim(p.metadata->>'contact_person_name_2'), '')))
      ORDER BY c.created_at, c.id LIMIT 1
    ) secondary_contact ON true
    CROSS JOIN LATERAL (
      SELECT jsonb_strip_nulls(jsonb_object_agg(slot, coalesce(nullif(trim(row_data.value->>slot), ''),
        nullif(trim(p.metadata->>slot), ''), nullif(trim(fallback), '')))) AS value
      FROM (VALUES
        ('biz_contact_no_1', pm.primary_mobile), ('biz_contact_no_2', NULL),
        ('biz_alt_no_1', NULL), ('biz_alt_no_2', NULL),
        ('contact_mobile_1_1', primary_contact.primary_mobile), ('contact_mobile_1_2', NULL),
        ('contact_alt_mobile_1_1', primary_contact.alternate_mobile), ('contact_alt_mobile_1_2', NULL),
        ('contact_mobile_2_1', secondary_contact.primary_mobile), ('contact_mobile_2_2', NULL),
        ('contact_alt_mobile_2_1', secondary_contact.alternate_mobile), ('contact_alt_mobile_2_2', NULL)
      ) AS fields(slot, fallback)
    ) phones
  ), filtered AS MATERIALIZED (
    SELECT r.*
    FROM rows r
    WHERE p_rules = '{}'::jsonb OR public.call_contacts_column_filter_matches(p_rules, p_match, jsonb_build_object(
      'code', jsonb_build_array(r.code),
      'name', jsonb_build_array(r.name),
      'cp1Name', jsonb_build_array(r.cp1_name),
      'cp2Name', jsonb_build_array(r.cp2_name),
      'biz_contact_no_1', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'biz_contact_no_1')),
      'biz_contact_no_2', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'biz_contact_no_2')),
      'biz_alt_no_1', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'biz_alt_no_1')),
      'biz_alt_no_2', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'biz_alt_no_2')),
      'cp1', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'contact_mobile_1_1'),
        public.call_contacts_phone_suffix(r.phones->>'contact_mobile_1_2'),
        public.call_contacts_phone_suffix(r.phones->>'contact_alt_mobile_1_1'),
        public.call_contacts_phone_suffix(r.phones->>'contact_alt_mobile_1_2')),
      'cp2', jsonb_build_array(public.call_contacts_phone_suffix(r.phones->>'contact_mobile_2_1'),
        public.call_contacts_phone_suffix(r.phones->>'contact_mobile_2_2'),
        public.call_contacts_phone_suffix(r.phones->>'contact_alt_mobile_2_1'),
        public.call_contacts_phone_suffix(r.phones->>'contact_alt_mobile_2_2')),
      'billingRoute', jsonb_build_array(CASE r.billing_route
        WHEN 'DIRECT_COMPANY_BILLING' THEN 'Direct Company'
        WHEN 'DISTRIBUTOR_BILLED' THEN 'Distributor Billed'
        WHEN 'DEALER_BILLED' THEN 'Dealer Billed'
        ELSE r.billing_route END),
      'partyHub', jsonb_build_array(r.party_hub),
      'state', jsonb_build_array(r.state),
      'district', jsonb_build_array(r.district),
      'marketCoverageAreas', CASE jsonb_typeof(r.market_coverage_areas)
        WHEN 'array' THEN r.market_coverage_areas
        WHEN 'string' THEN to_jsonb(string_to_array(r.market_coverage_areas #>> '{}', ','))
        ELSE '[]'::jsonb END,
      'branch', coalesce(p_branch_values->lower(r.branch), '[]'::jsonb),
      'status', jsonb_build_array('Active')
    ))
  ), page AS (
    SELECT * FROM filtered ORDER BY name, id
    LIMIT CASE WHEN p_rules <> '{}'::jsonb THEN greatest(1, least(1000, p_limit)) END
    OFFSET CASE WHEN p_rules <> '{}'::jsonb THEN greatest(0, p_offset) ELSE 0 END
  )
  SELECT jsonb_build_object('total', CASE WHEN p_rules = '{}'::jsonb THEN (SELECT count(*) FROM matching)
    ELSE (SELECT count(*) FROM filtered) END, 'items',
    coalesce((SELECT jsonb_agg(to_jsonb(row) ORDER BY row.name, row.id) FROM page row), '[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.call_contacts_phone_suffix(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contacts_phone_suffix(text)
  TO service_role;
REVOKE ALL ON FUNCTION public.call_contacts_column_filter_matches(jsonb, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contacts_column_filter_matches(jsonb, text, jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.call_contacts_read_filtered(uuid, uuid, boolean, text[], boolean, text, uuid, uuid, boolean, text, integer, integer, jsonb, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contacts_read_filtered(uuid, uuid, boolean, text[], boolean, text, uuid, uuid, boolean, text, integer, integer, jsonb, text, jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.call_contact_party_directory_filtered(uuid, uuid, boolean, text[], text, integer, integer, jsonb, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contact_party_directory_filtered(uuid, uuid, boolean, text[], text, integer, integer, jsonb, text, jsonb)
  TO service_role;

COMMIT;
