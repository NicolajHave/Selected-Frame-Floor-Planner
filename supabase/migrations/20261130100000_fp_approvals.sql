-- Shop Planner (fp_): approval through a view-only link, what happened on
-- the link, and a mail when a plan is approved.
--
--   Approval — someone with a link approves the plan exactly as they see
--     it, under their name. The plan as approved is kept, so it can be
--     opened again whatever is done to the plan afterwards. Nothing is
--     locked: a plan changed after its approval simply says so, and can be
--     approved again.
--   Tracking — a link remembers how often it was opened, and when first
--     and last. Only the plan's owner and editors see that. No address or
--     device is kept, and people on the plan are not counted.
--   Mail — on approval the plan's owner and whoever made the link get a
--     mail, once a mail service is set up (two secrets in the Vault:
--     fp_resend_api_key and fp_mail_from). Without them approval works
--     the same, without the mail.
--
-- Same rules as the rest of the fp_ API: tables are closed to clients and
-- all access goes through the security-definer functions below.

alter table public.fp_share_links
  add column opens integer not null default 0,
  add column first_opened_at timestamptz,
  add column last_opened_at timestamptz;

create table public.fp_approvals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.fp_projects (id) on delete cascade,
  -- The link it was approved through.
  token text not null,
  approved_by text not null check (char_length(approved_by) between 1 and 80),
  note text check (note is null or char_length(note) <= 1000),
  approved_at timestamptz not null default now(),
  -- The plan's version that was approved, and the plan as it was then.
  version integer not null,
  name text not null,
  data jsonb not null,
  -- What became of the mail: 'sent', 'not set up', or why it failed.
  mail text
);
create index fp_approvals_project_idx on public.fp_approvals (project_id, approved_at desc);

alter table public.fp_approvals enable row level security;
revoke all on public.fp_approvals from anon, authenticated;

-- An approval without the plan it kept.
create function public.fp_approval_json(a public.fp_approvals) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', a.id, 'approved_by', a.approved_by, 'note', a.note, 'approved_at', a.approved_at,
    'version', a.version, 'name', a.name
  )
$$;

-- Where a plan stands: its latest approval (or null), whether the plan is
-- still that version, and how many links to it work.
create function public.fp_approval_state(p_project uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'approval', (
      select public.fp_approval_json(a) from public.fp_approvals a
      where a.project_id = p.id order by a.approved_at desc limit 1
    ),
    'current', coalesce((
      select a.version = p.version from public.fp_approvals a
      where a.project_id = p.id order by a.approved_at desc limit 1
    ), false),
    'links', (
      select count(*) from public.fp_share_links l
      where l.project_id = p.id and l.revoked_at is null and l.expires_at > now()
    )
  )
  from public.fp_projects p
  where p.id = p_project
$$;

-- As before, plus: the plan's version and where its approval stands, and
-- the opening is counted — unless it is someone on the plan, or the same
-- visit (within ten minutes of the last one counted).
create or replace function public.fp_get_shared_project(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l public.fp_share_links;
  p public.fp_projects;
  state jsonb;
begin
  select * into l from public.fp_share_links where token = p_token and revoked_at is null;
  if l.token is null then
    return null;
  end if;
  if l.expires_at <= now() then
    return jsonb_build_object('expired', true);
  end if;
  select * into p from public.fp_projects where id = l.project_id;
  if public.fp_role(p.id) is null and (l.last_opened_at is null or l.last_opened_at < now() - interval '10 minutes') then
    update public.fp_share_links
    set opens = opens + 1, first_opened_at = coalesce(first_opened_at, now()), last_opened_at = now()
    where token = p_token;
  end if;
  state := public.fp_approval_state(p.id);
  return jsonb_build_object(
    'name', p.name, 'data', p.data, 'updated_at', p.updated_at, 'owner_email', p.owner_email,
    'version', p.version, 'approval', state -> 'approval', 'approved_current', state -> 'current'
  );
end
$$;

-- Owners and editors see how each link was used.
create or replace function public.fp_list_links(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.fp_require(p_id, array['owner', 'editor']);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'token', l.token, 'created_at', l.created_at, 'created_by_email', l.created_by_email, 'expires_at', l.expires_at,
      'opens', l.opens, 'first_opened_at', l.first_opened_at, 'last_opened_at', l.last_opened_at
    ) order by l.created_at desc)
    from public.fp_share_links l
    where l.project_id = p_id and l.revoked_at is null and l.expires_at > now()
  ), '[]'::jsonb);
end
$$;

-- ---------------------------------------------------------------------------
-- The mail

create function public.fp_html(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

-- Whether a mail service is set up: its key and the address mails come from.
create function public.fp_mail_is_set_up() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from vault.decrypted_secrets
          where name in ('fp_resend_api_key', 'fp_mail_from') and coalesce(decrypted_secret, '') <> '') = 2
$$;

-- Hands the mail about one approval to the mail service. Says what became of it.
create function public.fp_send_approval_mail(p_approval uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a public.fp_approvals;
  p public.fp_projects;
  key text := (select decrypted_secret from vault.decrypted_secrets where name = 'fp_resend_api_key' limit 1);
  sender text := (select decrypted_secret from vault.decrypted_secrets where name = 'fp_mail_from' limit 1);
  recipients text[];
  at_ text;
begin
  if coalesce(key, '') = '' or coalesce(sender, '') = '' then
    return 'not set up';
  end if;
  select * into a from public.fp_approvals where id = p_approval;
  select * into p from public.fp_projects where id = a.project_id;
  if a.id is null or p.id is null then
    return 'failed: approval not found';
  end if;
  -- The plan's owner, and whoever made the link if that is someone else.
  recipients := array(
    select distinct e
    from unnest(array[p.owner_email, (select created_by_email from public.fp_share_links where token = a.token)]) as e
    where e is not null and e like '%@bestseller.com'
  );
  if coalesce(array_length(recipients, 1), 0) = 0 then
    return 'failed: no one to send to';
  end if;
  at_ := to_char(a.approved_at at time zone 'Europe/Copenhagen', 'FMDD Mon YYYY, HH24:MI');
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', sender,
      'to', to_jsonb(recipients),
      'subject', 'Approved: ' || a.name,
      'text',
        a.approved_by || ' approved the plan "' || a.name || '" on its view-only link, ' || at_ || '.' || E'\n\n'
        || case when a.note is not null then 'Their note: ' || a.note || E'\n\n' else '' end
        || 'The plan as it was approved is kept with it: open the plan in the planner, then Share.' || E'\n'
        || 'https://selected-frame-floor-planner.vercel.app',
      'html',
        '<p><strong>' || public.fp_html(a.approved_by) || '</strong> approved the plan <strong>'
        || public.fp_html(a.name) || '</strong> on its view-only link, ' || at_ || '.</p>'
        || case when a.note is not null then '<p>Their note:<br>' || replace(public.fp_html(a.note), E'\n', '<br>') || '</p>' else '' end
        || '<p>The plan as it was approved is kept with it: open the plan in the planner, then Share.<br>'
        || '<a href="https://selected-frame-floor-planner.vercel.app">selected-frame-floor-planner.vercel.app</a></p>'
    )
  );
  return 'sent';
end
$$;

-- ---------------------------------------------------------------------------
-- Approving, through a link

-- `p_version` is the version the visitor has on screen: a plan changed
-- since they opened it is not what they looked at, so it is not approved.
create function public.fp_approve_shared(p_token text, p_name text, p_note text, p_version integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pid uuid := public.fp_link_project(p_token);
  n text := trim(coalesce(p_name, ''));
  note_ text := nullif(trim(coalesce(p_note, '')), '');
  p public.fp_projects;
  last public.fp_approvals;
  a public.fp_approvals;
begin
  if n = '' or char_length(n) > 80 then
    raise exception 'Give your name (up to 80 characters).' using errcode = '22023';
  end if;
  if char_length(coalesce(note_, '')) > 1000 then
    raise exception 'Keep the note under 1000 characters.' using errcode = '22023';
  end if;
  select * into p from public.fp_projects where id = pid for share;
  if p.version is distinct from p_version then
    raise exception 'The plan was changed after you opened it. Reload the page to see it as it is now.' using errcode = 'P0003';
  end if;
  select * into last from public.fp_approvals where project_id = pid order by approved_at desc limit 1;
  -- Already approved as it stands: that approval is the answer.
  if last.id is not null and last.version = p.version then
    return public.fp_approval_json(last);
  end if;
  if (select count(*) from public.fp_approvals where project_id = pid and approved_at > now() - interval '1 hour') >= 10 then
    raise exception 'This plan was approved many times within the hour. Try again later.' using errcode = '54000';
  end if;
  insert into public.fp_approvals (project_id, token, approved_by, note, version, name, data)
  values (pid, p_token, n, note_, p.version, p.name, p.data)
  returning * into a;
  -- The five latest are kept.
  delete from public.fp_approvals
  where project_id = pid
    and id not in (select id from public.fp_approvals where project_id = pid order by approved_at desc limit 5);
  -- The mail never stands in the way of the approval.
  begin
    update public.fp_approvals set mail = public.fp_send_approval_mail(a.id) where id = a.id;
  exception when others then
    update public.fp_approvals set mail = left('failed: ' || sqlerrm, 200) where id = a.id;
  end;
  return public.fp_approval_json(a);
end
$$;

-- ---------------------------------------------------------------------------
-- For people on the plan

-- Where the plan stands, its approvals (latest first, with what became of
-- each mail), and whether a mail service is set up.
create function public.fp_list_approvals(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.fp_require(p_id, array['owner', 'editor', 'viewer']);
  return public.fp_approval_state(p_id) || jsonb_build_object(
    'approvals', coalesce((
      select jsonb_agg(public.fp_approval_json(a) || jsonb_build_object('mail', a.mail) order by a.approved_at desc)
      from public.fp_approvals a where a.project_id = p_id
    ), '[]'::jsonb),
    'mail_ready', public.fp_mail_is_set_up()
  );
end
$$;

-- One approval with the plan as it was approved.
create function public.fp_get_approval(p_approval uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  a public.fp_approvals;
begin
  select * into a from public.fp_approvals where id = p_approval;
  if a.id is null then
    raise exception 'Approval not found.' using errcode = 'P0002';
  end if;
  perform public.fp_require(a.project_id, array['owner', 'editor', 'viewer']);
  return public.fp_approval_json(a) || jsonb_build_object('data', a.data);
end
$$;

-- Where each of the caller's plans stands, by plan id: for the list of plans.
create function public.fp_approval_states() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me text := public.fp_current_email();
begin
  if me is null then
    raise exception 'Sign in with a confirmed @bestseller.com account.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_object_agg(p.id, public.fp_approval_state(p.id))
    from public.fp_projects p
    where p.owner_id = auth.uid()
       or exists (select 1 from public.fp_project_members m where m.project_id = p.id and m.email = me)
  ), '{}'::jsonb);
end
$$;

revoke execute on function
  public.fp_approval_json(public.fp_approvals), public.fp_approval_state(uuid),
  public.fp_html(text), public.fp_mail_is_set_up(), public.fp_send_approval_mail(uuid),
  public.fp_approve_shared(text, text, text, integer),
  public.fp_list_approvals(uuid), public.fp_get_approval(uuid), public.fp_approval_states()
from public, anon, authenticated;

grant execute on function
  public.fp_list_approvals(uuid), public.fp_get_approval(uuid), public.fp_approval_states()
to authenticated;

grant execute on function public.fp_approve_shared(text, text, text, integer) to anon, authenticated;
