BEGIN;

CREATE TABLE IF NOT EXISTS public.call_contact_groups (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  owner_user_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('private', 'shared')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  branch_code text,
  audience text NOT NULL DEFAULT 'members' CHECK (audience IN ('members', 'branch')),
  archived_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  CHECK (audience = 'members' OR (scope = 'shared' AND branch_code IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.call_contacts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  owner_user_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('private', 'shared')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  mobile text NOT NULL CHECK (mobile ~ '^\+91[2-9][0-9]{9}$'),
  alternate text CHECK (alternate ~ '^\+91[2-9][0-9]{9}$' AND alternate <> mobile),
  branch_code text,
  details jsonb NOT NULL DEFAULT '{}',
  archived_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.call_contact_group_links (
  tenant_id uuid NOT NULL,
  group_id uuid NOT NULL,
  contact_id uuid NOT NULL,
  custom_values jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, group_id, contact_id),
  FOREIGN KEY (tenant_id, group_id) REFERENCES public.call_contact_groups (tenant_id, id),
  FOREIGN KEY (tenant_id, contact_id) REFERENCES public.call_contacts (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.call_contact_group_access (
  tenant_id uuid NOT NULL,
  group_id uuid NOT NULL,
  user_id uuid NOT NULL,
  can_manage boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, group_id, user_id),
  FOREIGN KEY (tenant_id, group_id) REFERENCES public.call_contact_groups (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.call_contact_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  owner_user_id uuid NOT NULL,
  group_id uuid,
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  field_type text NOT NULL CHECK (field_type IN ('text', 'number', 'date', 'dropdown')),
  choices jsonb NOT NULL DEFAULT '[]',
  FOREIGN KEY (tenant_id, group_id) REFERENCES public.call_contact_groups (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.call_contact_audit (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  actor_label text NOT NULL,
  request_id uuid NOT NULL,
  action text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('private', 'shared')),
  entity_id uuid,
  entity_label text NOT NULL DEFAULT '',
  group_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, actor_user_id, request_id)
);

CREATE INDEX IF NOT EXISTS call_contacts_by_tenant_owner ON public.call_contacts (tenant_id, scope, owner_user_id, name, id);
CREATE INDEX IF NOT EXISTS call_contact_groups_by_tenant ON public.call_contact_groups (tenant_id, scope, owner_user_id, name, id);
CREATE INDEX IF NOT EXISTS call_contact_links_by_contact ON public.call_contact_group_links (tenant_id, contact_id, group_id);
CREATE INDEX IF NOT EXISTS call_contact_access_by_user ON public.call_contact_group_access (tenant_id, user_id, group_id);
CREATE INDEX IF NOT EXISTS call_contact_fields_by_scope ON public.call_contact_field_definitions (tenant_id, group_id, owner_user_id);
CREATE INDEX IF NOT EXISTS call_contact_audit_by_tenant ON public.call_contact_audit (tenant_id, scope, event_id DESC);

ALTER TABLE public.call_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_contact_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_contact_group_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_contact_group_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_contact_field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_contact_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.call_contacts, public.call_contact_groups, public.call_contact_group_links,
  public.call_contact_group_access, public.call_contact_field_definitions, public.call_contact_audit
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_contacts, public.call_contact_groups,
  public.call_contact_group_links, public.call_contact_group_access, public.call_contact_field_definitions,
  public.call_contact_audit TO service_role;
REVOKE ALL ON SEQUENCE public.call_contact_audit_event_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.call_contact_audit_event_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.call_contact_party_meta(value text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
BEGIN
  IF left(value, 16) = 'SWAN_PARTY_META:' THEN
    RETURN substring(value from 17)::jsonb;
  END IF;
  RETURN '{}'::jsonb;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN '{}'::jsonb;
END;
$$;

-- S07/S08 are read-only. Raw numbers are visible only to the service role.
CREATE OR REPLACE FUNCTION public.call_contact_party_list(
  p_tenant uuid, p_employees uuid[], p_branches text[], p_party uuid,
  p_search text, p_limit integer, p_offset integer
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH matching AS MATERIALIZED (
    SELECT p.id, p.party_universal_code AS code, p.firm_name AS name, p.primary_mobile AS mobile,
      coalesce(nullif(to_jsonb(p)->>'our_company', ''), meta.value->>'our_company') AS branch,
      coalesce(
        nullif(meta.value->>'biz_alt_no_1', ''),
        (SELECT nullif(coalesce(nullif(pc.alternate_mobile, ''), pc.primary_mobile, pc.mobile_no), '')
           FROM public.party_contacts pc WHERE pc.party_id = p.id AND lower(coalesce(pc.status, 'active')) = 'active'
           AND (coalesce(nullif(pc.alternate_mobile, ''), pc.primary_mobile, pc.mobile_no) IS DISTINCT FROM p.primary_mobile)
           ORDER BY pc.is_primary DESC NULLS LAST, pc.created_at, pc.id LIMIT 1)
      ) AS alternate
    FROM public.party_master p
    CROSS JOIN LATERAL (SELECT public.call_contact_party_meta(p.business_nature) AS value) meta
    WHERE p.tenant_id = p_tenant AND (p_party IS NULL OR p.id = p_party)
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
      AND lower(trim(coalesce(nullif(to_jsonb(p)->>'our_company', ''), meta.value->>'our_company'))) = ANY(p_branches)
      AND EXISTS (
        SELECT 1 FROM public.party_team_assignments a
        WHERE a.tenant_id = p.tenant_id AND a.party_id = p.id
          AND lower(a.status) = 'active' AND a.employee_id = ANY(p_employees)
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(meta.value->'team_assignments') = 'array'
              THEN meta.value->'team_assignments' ELSE '[]'::jsonb END
            ) assignment WHERE assignment->>'employee_id' = a.employee_id::text)
      )
      AND (p_search = '' OR strpos(lower(concat_ws(' ', p.firm_name, p.party_universal_code)), lower(p_search)) > 0)
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'items',
    coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name, r.id) FROM (
      SELECT * FROM matching ORDER BY name, id LIMIT greatest(1, least(1000, p_limit)) OFFSET greatest(0, p_offset)
    ) r), '[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.call_contacts_read(
  p_tenant uuid, p_actor uuid, p_admin boolean, p_codes text[], p_unscoped boolean,
  p_scope text, p_group uuid, p_contact uuid, p_archived boolean,
  p_search text, p_limit integer, p_offset integer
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
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM candidates),
    'items', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name, r.id, r.group_id)
      FROM (SELECT * FROM candidates ORDER BY name, id, group_id
        LIMIT greatest(1, least(1000, p_limit)) OFFSET greatest(0, p_offset)) r), '[]'::jsonb),
    'groups', coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'branch_code', g.branch_code,
      'audience', g.audience, 'revision', g.revision, 'archived_at', g.archived_at, 'can_manage', g.can_manage,
      'can_edit_owned', g.scope = 'private' AND g.owner_user_id = p_actor) ORDER BY g.name) FROM visible_groups g), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.call_contacts_write(
  p_tenant uuid, p_actor uuid, p_actor_label text, p_admin boolean, p_codes text[],
  p_request uuid, p_action text, p_args jsonb
) RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  group_row public.call_contact_groups;
  contact_row public.call_contacts;
  group_id_arg uuid := nullif(p_args->>'groupId', '')::uuid;
  contact_id_arg uuid := nullif(p_args->>'id', '')::uuid;
  branch_arg text := nullif(p_args->>'branch', '');
  scope_arg text := p_args->>'scope';
  revision_arg integer := nullif(p_args->>'revision', '')::integer;
  group_ids uuid[];
  entity uuid;
  label text := '';
  target_user uuid;
BEGIN
  -- Serialize directory changes in this tenant, including revocation and duplicate checks.
  PERFORM pg_advisory_xact_lock(hashtext('call_contacts'), hashtext(p_tenant::text));
  SELECT entity_id INTO entity FROM public.call_contact_audit
    WHERE tenant_id = p_tenant AND actor_user_id = p_actor AND request_id = p_request;
  IF FOUND THEN RETURN entity; END IF;

  IF scope_arg IS NULL OR scope_arg NOT IN ('private', 'shared') THEN RAISE EXCEPTION 'Invalid contact scope' USING ERRCODE = '22023'; END IF;
  IF branch_arg IS NOT NULL AND NOT (branch_arg = ANY(p_codes)) THEN RAISE EXCEPTION 'Branch access denied' USING ERRCODE = '42501'; END IF;

  IF group_id_arg IS NOT NULL THEN
    SELECT * INTO group_row FROM public.call_contact_groups g WHERE g.tenant_id = p_tenant AND g.id = group_id_arg;
    IF NOT FOUND OR group_row.scope <> scope_arg OR
      (group_row.branch_code IS NOT NULL AND NOT (group_row.branch_code = ANY(p_codes))) OR
      (scope_arg = 'private' AND group_row.owner_user_id <> p_actor) OR
      (scope_arg = 'shared' AND NOT p_admin AND NOT EXISTS (
        SELECT 1 FROM public.call_contact_group_access a WHERE a.tenant_id = p_tenant AND a.group_id = group_id_arg
          AND a.user_id = p_actor AND a.can_manage
      )) THEN RAISE EXCEPTION 'Group access denied' USING ERRCODE = '42501'; END IF;
    IF group_row.archived_at IS NOT NULL AND p_action <> 'restore_group' THEN
      RAISE EXCEPTION 'Group was archived' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_action IN ('save_contact', 'archive_contact', 'restore_contact', 'unlink_contact') THEN
    IF scope_arg = 'shared' AND group_id_arg IS NULL THEN RAISE EXCEPTION 'Select a shared group' USING ERRCODE = '22023'; END IF;
    IF contact_id_arg IS NOT NULL THEN
      SELECT * INTO contact_row FROM public.call_contacts c WHERE c.tenant_id = p_tenant AND c.id = contact_id_arg;
      IF NOT FOUND OR contact_row.scope <> scope_arg OR
        (scope_arg = 'private' AND (contact_row.owner_user_id <> p_actor OR
          (contact_row.branch_code IS NOT NULL AND NOT (contact_row.branch_code = ANY(p_codes))))) OR
        (scope_arg = 'shared' AND NOT EXISTS (SELECT 1 FROM public.call_contact_group_links l
          WHERE l.tenant_id = p_tenant AND l.group_id = group_id_arg AND l.contact_id = contact_id_arg)) THEN
        RAISE EXCEPTION 'Contact access denied' USING ERRCODE = '42501';
      END IF;
      IF revision_arg IS DISTINCT FROM contact_row.revision THEN RAISE EXCEPTION 'Contact changed. Refresh and try again.' USING ERRCODE = '40001'; END IF;
      IF p_action = 'save_contact' AND contact_row.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Restore this contact before editing' USING ERRCODE = '22023'; END IF;
    END IF;

    IF p_action = 'save_contact' THEN
      -- Private contacts may be linked to multiple private groups. Shared edits are isolated to the chosen group.
      IF scope_arg = 'private' THEN
        SELECT coalesce(array_agg(DISTINCT value::uuid), ARRAY[]::uuid[]) INTO group_ids
          FROM jsonb_array_elements_text(coalesce(p_args->'groupIds', '[]'));
        IF EXISTS (SELECT 1 FROM unnest(group_ids) group_key WHERE NOT EXISTS (
          SELECT 1 FROM public.call_contact_groups g WHERE g.tenant_id = p_tenant AND g.id = group_key
            AND g.scope = 'private' AND g.owner_user_id = p_actor AND g.archived_at IS NULL
            AND (g.branch_code IS NULL OR g.branch_code = ANY(p_codes))
            AND (g.branch_code IS NULL OR g.branch_code = branch_arg)
        )) THEN RAISE EXCEPTION 'Group does not belong to this contact scope' USING ERRCODE = '42501'; END IF;
      ELSE
        group_ids := ARRAY[group_id_arg];
        branch_arg := group_row.branch_code;
      END IF;
    END IF;

    IF p_action IN ('save_contact', 'restore_contact') AND EXISTS (
      SELECT 1 FROM public.call_contacts c WHERE c.tenant_id = p_tenant AND c.scope = scope_arg AND c.archived_at IS NULL
        AND c.id IS DISTINCT FROM contact_id_arg
        AND (c.mobile IN (coalesce(p_args->>'mobile', contact_row.mobile), CASE WHEN p_action = 'save_contact' THEN p_args->>'alternate' ELSE contact_row.alternate END)
          OR c.alternate IN (coalesce(p_args->>'mobile', contact_row.mobile), CASE WHEN p_action = 'save_contact' THEN p_args->>'alternate' ELSE contact_row.alternate END))
        AND ((scope_arg = 'private' AND c.owner_user_id = p_actor) OR (scope_arg = 'shared' AND EXISTS (
          SELECT 1 FROM public.call_contact_group_links l WHERE l.tenant_id = p_tenant AND l.contact_id = c.id AND l.group_id = group_id_arg
        )))
    ) THEN RAISE EXCEPTION 'That number is already saved' USING ERRCODE = '23505'; END IF;

    IF p_action = 'save_contact' THEN
      label := p_args->>'name';
      -- A reused shared record is split before editing so other groups keep their own values.
      IF contact_id_arg IS NULL OR (scope_arg = 'shared' AND EXISTS (
        SELECT 1 FROM public.call_contact_group_links l WHERE l.tenant_id = p_tenant AND l.contact_id = contact_id_arg AND l.group_id <> group_id_arg
      )) THEN
        INSERT INTO public.call_contacts (tenant_id, owner_user_id, scope, name, mobile, alternate, branch_code, details)
          VALUES (p_tenant, p_actor, scope_arg, label, p_args->>'mobile', nullif(p_args->>'alternate', ''), branch_arg, p_args->'details')
          RETURNING id INTO entity;
        IF contact_id_arg IS NOT NULL THEN
          DELETE FROM public.call_contact_group_links WHERE tenant_id = p_tenant AND contact_id = contact_id_arg AND group_id = group_id_arg;
        END IF;
      ELSE
        UPDATE public.call_contacts SET name = label, mobile = p_args->>'mobile', alternate = nullif(p_args->>'alternate', ''),
          branch_code = branch_arg, details = p_args->'details', revision = revision + 1
          WHERE tenant_id = p_tenant AND id = contact_id_arg RETURNING id INTO entity;
      END IF;
      IF scope_arg = 'private' THEN
        DELETE FROM public.call_contact_group_links l WHERE l.tenant_id = p_tenant AND l.contact_id = entity AND NOT (l.group_id = ANY(group_ids));
      END IF;
      INSERT INTO public.call_contact_group_links (tenant_id, group_id, contact_id, custom_values)
        SELECT p_tenant, group_key, entity, coalesce(p_args->'values', '{}') FROM unnest(group_ids) group_key
        ON CONFLICT (tenant_id, group_id, contact_id) DO UPDATE SET custom_values = EXCLUDED.custom_values;
    ELSIF contact_id_arg IS NULL THEN
      RAISE EXCEPTION 'Contact is required' USING ERRCODE = '22023';
    ELSIF p_action = 'unlink_contact' THEN
      IF group_id_arg IS NULL THEN RAISE EXCEPTION 'Select a group' USING ERRCODE = '22023'; END IF;
      IF scope_arg = 'shared' AND (SELECT count(*) FROM public.call_contact_group_links l WHERE l.tenant_id = p_tenant AND l.contact_id = contact_id_arg) = 1 THEN
        UPDATE public.call_contacts SET archived_at = now(), revision = revision + 1 WHERE tenant_id = p_tenant AND id = contact_id_arg;
      ELSE
        DELETE FROM public.call_contact_group_links WHERE tenant_id = p_tenant AND contact_id = contact_id_arg AND group_id = group_id_arg;
        UPDATE public.call_contacts SET revision = revision + 1 WHERE tenant_id = p_tenant AND id = contact_id_arg;
      END IF;
      entity := contact_id_arg;
      label := contact_row.name;
    ELSE
      IF scope_arg = 'shared' AND EXISTS (SELECT 1 FROM public.call_contact_group_links l WHERE l.tenant_id = p_tenant AND l.contact_id = contact_id_arg AND l.group_id <> group_id_arg) THEN
        RAISE EXCEPTION 'Remove the contact from this group to keep it in other groups' USING ERRCODE = '22023';
      END IF;
      UPDATE public.call_contacts SET archived_at = CASE WHEN p_action = 'archive_contact' THEN now() ELSE NULL END, revision = revision + 1
        WHERE tenant_id = p_tenant AND id = contact_id_arg;
      entity := contact_id_arg;
      label := contact_row.name;
    END IF;
  ELSIF p_action = 'link_contact' THEN
    -- Only the workspace administrator may share a shared record into another group.
    IF NOT p_admin OR scope_arg <> 'shared' OR group_id_arg IS NULL THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
    SELECT * INTO contact_row FROM public.call_contacts c WHERE c.tenant_id = p_tenant AND c.id = contact_id_arg AND c.scope = 'shared' AND c.archived_at IS NULL;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.call_contact_group_links l JOIN public.call_contact_groups g ON g.tenant_id = l.tenant_id AND g.id = l.group_id
      WHERE l.tenant_id = p_tenant AND l.contact_id = contact_id_arg AND g.archived_at IS NULL
      AND (g.branch_code IS NULL OR g.branch_code = ANY(p_codes))
    ) THEN RAISE EXCEPTION 'Contact access denied' USING ERRCODE = '42501'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.call_contact_group_links l JOIN public.call_contacts c ON c.tenant_id = l.tenant_id AND c.id = l.contact_id
      WHERE l.tenant_id = p_tenant AND l.group_id = group_id_arg AND c.id <> contact_id_arg AND c.archived_at IS NULL
        AND (c.mobile IN (contact_row.mobile, contact_row.alternate) OR c.alternate IN (contact_row.mobile, contact_row.alternate))
    ) THEN RAISE EXCEPTION 'That number is already saved in this group' USING ERRCODE = '23505'; END IF;
    INSERT INTO public.call_contact_group_links (tenant_id, group_id, contact_id) VALUES (p_tenant, group_id_arg, contact_id_arg)
      ON CONFLICT DO NOTHING;
    entity := contact_id_arg;
    label := contact_row.name;
  ELSIF p_action IN ('save_group', 'archive_group', 'restore_group') THEN
    IF scope_arg = 'shared' AND NOT p_admin AND (p_action <> 'save_group' OR group_id_arg IS NULL) THEN
      RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
    END IF;
    IF group_id_arg IS NOT NULL AND revision_arg IS DISTINCT FROM group_row.revision THEN
      RAISE EXCEPTION 'Group changed. Refresh and try again.' USING ERRCODE = '40001';
    END IF;
    IF p_action = 'save_group' THEN
      label := p_args->>'name';
      IF group_id_arg IS NULL THEN
        IF (SELECT count(*) FROM public.call_contact_groups g WHERE g.tenant_id = p_tenant AND g.scope = scope_arg
          AND (scope_arg = 'shared' OR g.owner_user_id = p_actor) AND g.archived_at IS NULL) >= 100 THEN
          RAISE EXCEPTION 'The active group limit is 100' USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.call_contact_groups (tenant_id, owner_user_id, scope, name, branch_code, audience)
          VALUES (p_tenant, p_actor, scope_arg, label, branch_arg, coalesce(p_args->>'audience', 'members'))
          RETURNING id INTO entity;
      ELSE
        -- Branch is fixed once a group is created. Moving contacts to another branch requires a group in that branch.
        UPDATE public.call_contact_groups SET name = label,
          audience = CASE WHEN p_admin AND scope_arg = 'shared' THEN coalesce(p_args->>'audience', audience) ELSE audience END,
          revision = revision + 1 WHERE tenant_id = p_tenant AND id = group_id_arg;
        entity := group_id_arg;
      END IF;
    ELSE
      IF group_id_arg IS NULL THEN RAISE EXCEPTION 'Select a group' USING ERRCODE = '22023'; END IF;
      UPDATE public.call_contact_groups SET archived_at = CASE WHEN p_action = 'archive_group' THEN now() ELSE NULL END, revision = revision + 1
        WHERE tenant_id = p_tenant AND id = group_id_arg;
      entity := group_id_arg;
      label := group_row.name;
    END IF;
    group_id_arg := entity;
  ELSIF p_action IN ('set_access', 'revoke_access') THEN
    IF NOT p_admin OR scope_arg <> 'shared' OR group_id_arg IS NULL THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
    target_user := (p_args->>'userId')::uuid;
    IF p_action = 'set_access' THEN
      INSERT INTO public.call_contact_group_access (tenant_id, group_id, user_id, can_manage)
        VALUES (p_tenant, group_id_arg, target_user, coalesce((p_args->>'manage')::boolean, false))
        ON CONFLICT (tenant_id, group_id, user_id) DO UPDATE SET can_manage = EXCLUDED.can_manage;
    ELSE
      DELETE FROM public.call_contact_group_access WHERE tenant_id = p_tenant AND group_id = group_id_arg AND user_id = target_user;
    END IF;
    entity := target_user;
    label := p_args->>'userLabel';
  ELSIF p_action = 'create_field' THEN
    IF (scope_arg = 'shared' AND (NOT p_admin OR group_id_arg IS NULL))
      OR (scope_arg = 'private' AND group_id_arg IS NOT NULL) THEN RAISE EXCEPTION 'Field access denied' USING ERRCODE = '42501'; END IF;
    label := p_args->>'label';
    IF (SELECT count(*) FROM public.call_contact_field_definitions f WHERE f.tenant_id = p_tenant
      AND (f.group_id = group_id_arg OR (f.group_id IS NULL AND group_id_arg IS NULL AND f.owner_user_id = p_actor))) >= 24 THEN
      RAISE EXCEPTION 'The custom field limit is 24' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.call_contact_field_definitions f WHERE f.tenant_id = p_tenant AND lower(f.label) = lower(label)
      AND (f.group_id = group_id_arg OR (f.group_id IS NULL AND group_id_arg IS NULL AND f.owner_user_id = p_actor))) THEN
      RAISE EXCEPTION 'A custom field with that name already exists' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.call_contact_field_definitions (tenant_id, owner_user_id, group_id, label, field_type, choices)
      VALUES (p_tenant, p_actor, group_id_arg, label, p_args->>'fieldType', p_args->'choices') RETURNING id INTO entity;
  ELSE
    RAISE EXCEPTION 'Unsupported directory action' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.call_contact_audit (tenant_id, actor_user_id, actor_label, request_id, action, scope, entity_id, entity_label, group_id)
    VALUES (p_tenant, p_actor, p_actor_label, p_request, p_action, scope_arg, entity, coalesce(label, ''), group_id_arg);
  RETURN entity;
END;
$$;

REVOKE ALL ON FUNCTION public.call_contact_party_meta(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.call_contact_party_list(uuid, uuid[], text[], uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.call_contacts_read(uuid, uuid, boolean, text[], boolean, text, uuid, uuid, boolean, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.call_contacts_write(uuid, uuid, text, boolean, text[], uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_contact_party_meta(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.call_contact_party_list(uuid, uuid[], text[], uuid, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.call_contacts_read(uuid, uuid, boolean, text[], boolean, text, uuid, uuid, boolean, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.call_contacts_write(uuid, uuid, text, boolean, text[], uuid, text, jsonb) TO service_role;

COMMIT;
