BEGIN;

-- Read-only projection for Contact List > Assigned Parties.
CREATE OR REPLACE FUNCTION public.call_contact_party_directory_details(
  p_tenant uuid, p_viewer uuid, p_admin boolean, p_branches text[],
  p_search text, p_limit integer, p_offset integer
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
  ), page AS (
    SELECT * FROM matching ORDER BY name, id
    LIMIT greatest(1, least(1000, p_limit)) OFFSET greatest(0, p_offset)
  ), rows AS (
    SELECT p.id, p.code, p.name, p.branch, phones.value AS phones,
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
    FROM page p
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
      SELECT c.primary_mobile, c.alternate_mobile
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
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'items',
    coalesce((SELECT jsonb_agg(to_jsonb(row) ORDER BY row.name, row.id) FROM rows row), '[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.call_contact_party_directory_details(uuid, uuid, boolean, text[], text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contact_party_directory_details(uuid, uuid, boolean, text[], text, integer, integer)
  TO service_role;

COMMIT;
