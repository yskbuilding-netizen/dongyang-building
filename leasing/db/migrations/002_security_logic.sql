-- 권한 판단 함수, 상태 전환 규칙, 변경 이력, 공개 뷰, 문의 접수, RLS, 권한 부여
set search_path = bsn, public;

-- 함수 기본 EXECUTE 권한(PUBLIC) 제거: 아래에서 필요한 역할에만 명시적으로 부여한다.
alter default privileges in schema bsn revoke execute on functions from public;

-- ───────────────────────── 세션 기반 신원 판단 ─────────────────────────
-- 앱은 트랜잭션마다 app.session_hash(세션 토큰의 SHA-256)만 설정한다.
-- 직원 ID·역할은 앱이 주장하는 값이 아니라 DB 의 세션 테이블에서 도출된다.
create function bsn.current_staff_id() returns uuid
language sql stable security definer set search_path = bsn, public as $$
  select s.staff_id from bsn.sessions s join bsn.staff st on st.id = s.staff_id
  where s.token_hash = nullif(current_setting('app.session_hash', true), '')
    and s.expires_at > now() and st.status = 'active'
$$;

create function bsn.is_admin() returns boolean
language sql stable security definer set search_path = bsn, public as $$
  select exists (
    select 1 from bsn.sessions s join bsn.staff st on st.id = s.staff_id
    where s.token_hash = nullif(current_setting('app.session_hash', true), '')
      and s.expires_at > now() and st.status = 'active'
      and st.role = 'admin' and s.mfa_verified and st.mfa_enabled)
$$;

create function bsn.can_edit_building(bid text) returns boolean
language sql stable security definer set search_path = bsn, public as $$
  select bsn.is_admin() or exists (
    select 1 from bsn.building_assignments a
    where a.building_id = bid and a.staff_id = bsn.current_staff_id())
$$;

create function bsn.can_see_inquiry(assignee uuid, bid text) returns boolean
language sql stable security definer set search_path = bsn, public as $$
  select bsn.is_admin()
      or (assignee is not null and assignee = bsn.current_staff_id())
      or exists (select 1 from bsn.staff st where st.id = assignee and st.backup_staff_id = bsn.current_staff_id())
      or (bid is not null and exists (select 1 from bsn.building_assignments a
                                      where a.building_id = bid and a.staff_id = bsn.current_staff_id()))
$$;

-- ───────────────────────── 공통 트리거 ─────────────────────────
create function bsn.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- 변경 이력: TG_ARGV[0]=키 컬럼(쉼표 구분), [1]=값 가림 컬럼, [2]=기록 제외 컬럼(개인정보 등)
create function bsn.audit_row() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare
  o jsonb; n jsonb; ch jsonb := '{}'::jsonb; k text; r jsonb;
  pk_cols text[] := string_to_array(tg_argv[0], ',');
  redact text[] := coalesce(string_to_array(nullif(tg_argv[1], ''), ','), '{}');
  skip text[] := coalesce(string_to_array(nullif(tg_argv[2], ''), ','), '{}');
  pk text;
begin
  if tg_op in ('UPDATE', 'DELETE') then o := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  for k in select jsonb_object_keys(r) loop
    continue when k = any(skip) or k = 'updated_at';
    if (o -> k) is distinct from (n -> k) then
      if k = any(redact) then
        ch := ch || jsonb_build_object(k, jsonb_build_array('[가림]', '[변경됨]'));
      else
        ch := ch || jsonb_build_object(k, jsonb_build_array(o -> k, n -> k));
      end if;
    end if;
  end loop;
  if ch = '{}'::jsonb then return null; end if;
  select string_agg(r ->> c, '/') into pk from unnest(pk_cols) c;
  insert into bsn.audit_logs (staff_id, entity, entity_id, action, changes)
  values (bsn.current_staff_id(), tg_table_name, pk, lower(tg_op), ch);
  return null;
end $$;

create trigger t_audit after insert or update or delete on bsn.buildings for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.building_private for each row execute function bsn.audit_row('building_id', 'owner_phone,owner_email,owner_name');
create trigger t_audit after insert or update or delete on bsn.building_assignments for each row execute function bsn.audit_row('building_id,staff_id');
create trigger t_audit after insert or update or delete on bsn.spaces for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.listings for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.listing_private for each row execute function bsn.audit_row('listing_id');
create trigger t_audit after insert or update or delete on bsn.listing_spaces for each row execute function bsn.audit_row('listing_id,space_id');
create trigger t_audit after insert or update or delete on bsn.media for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.qr_links for each row execute function bsn.audit_row('code');
create trigger t_audit after insert or update or delete on bsn.campaigns for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.settings for each row execute function bsn.audit_row('id');
create trigger t_audit after insert or update or delete on bsn.staff for each row execute function bsn.audit_row('id', 'password_hash,mfa_secret_enc');
create trigger t_audit after update on bsn.inquiries for each row execute function bsn.audit_row('number', '',
  'contact_phone,contact_email,contact_name,contact_phone_hash,desired_use,desired_area,desired_move_in,message,visit_preference,first_touch,last_touch');

create trigger t_touch before update on bsn.buildings for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.building_private for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.spaces for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.listings for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.listing_private for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.inquiries for each row execute function bsn.touch_updated_at();
create trigger t_touch before update on bsn.settings for each row execute function bsn.touch_updated_at();

-- ID·QR 은 영구 식별자: 삭제 불가, 건물 재할당 불가
create function bsn.forbid_delete() returns trigger language plpgsql as $$
begin raise exception '% 는 삭제할 수 없습니다. 보관(archived) 상태로 전환하세요.', tg_table_name using errcode = 'P0001'; end $$;
create trigger t_nodelete before delete on bsn.buildings for each row execute function bsn.forbid_delete();
create trigger t_nodelete before delete on bsn.listings for each row execute function bsn.forbid_delete();
create trigger t_nodelete before delete on bsn.spaces for each row execute function bsn.forbid_delete();
create trigger t_nodelete before delete on bsn.qr_links for each row execute function bsn.forbid_delete();
create trigger t_nodelete before delete on bsn.inquiries for each row execute function bsn.forbid_delete();

create function bsn.qr_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.code <> old.code or new.building_id <> old.building_id) then
    raise exception 'QR 코드는 다른 건물에 재할당할 수 없습니다.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.listing_id is distinct from old.listing_id then
    raise exception 'QR 코드의 모집건 연결은 변경할 수 없습니다. 새 코드를 발급하세요.' using errcode = 'P0001';
  end if;
  if new.listing_id is not null and not exists (
    select 1 from bsn.listings l where l.id = new.listing_id and l.building_id = new.building_id) then
    raise exception 'QR 의 모집건은 같은 건물의 모집건이어야 합니다.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger t_qr_guard before insert or update on bsn.qr_links for each row execute function bsn.qr_guard();

create function bsn.space_guard() returns trigger language plpgsql as $$
begin
  if new.building_id <> old.building_id then
    raise exception '공간의 소속 건물은 변경할 수 없습니다.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger t_space_guard before update on bsn.spaces for each row execute function bsn.space_guard();

-- 건물 등록자는 자동으로 주 담당자가 된다 (담당자 미지정 상태 방지)
create function bsn.building_after_insert() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.current_staff_id();
begin
  insert into bsn.building_private (building_id) values (new.id) on conflict do nothing;
  if me is not null then
    insert into bsn.building_assignments (building_id, staff_id, kind) values (new.id, me, 'primary') on conflict do nothing;
  end if;
  return null;
end $$;
create trigger t_building_after_insert after insert on bsn.buildings for each row execute function bsn.building_after_insert();

-- ───────────────────────── 모집건 상태 규칙 ─────────────────────────
-- 공간이 이미 계약된(보관되지 않은) 다른 모집건에 포함되어 있는지
create function bsn.listing_conflicts(lid text) returns text
language sql stable security definer set search_path = bsn, public as $$
  select string_agg(distinct o.id, ',') from bsn.listing_spaces ls
  join bsn.listing_spaces os on os.space_id = ls.space_id and os.listing_id <> ls.listing_id
  join bsn.listings o on o.id = os.listing_id
  where ls.listing_id = lid and o.recruit_state = 'contracted' and o.publish_state <> 'archived'
$$;

create function bsn.listing_guard() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare
  admin boolean := bsn.is_admin();
  me uuid := bsn.current_staff_id();
  st bsn.settings;
  conflict text;
  ok boolean;
begin
  select * into st from bsn.settings;

  if tg_op = 'INSERT' then
    if new.publish_state not in ('draft', 'review') then
      raise exception '새 모집건은 초안 또는 검토 대기로만 등록할 수 있습니다.' using errcode = 'P0001';
    end if;
    if new.recruit_state not in ('recruiting', 'negotiating') then
      raise exception '새 모집건의 모집 상태가 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    new.approved_by := null; new.approved_at := null; new.created_by := coalesce(new.created_by, me);
  else
    if new.building_id <> old.building_id then
      raise exception '모집건의 소속 건물은 변경할 수 없습니다.' using errcode = 'P0001';
    end if;
    -- 승인 정보는 트리거만 기록한다
    new.approved_by := old.approved_by; new.approved_at := old.approved_at;

    -- 게시 상태 전환
    if new.publish_state <> old.publish_state then
      ok := case
        when old.publish_state = 'draft'    and new.publish_state = 'review' then true
        when old.publish_state = 'review'   and new.publish_state = 'draft' then true
        when old.publish_state = 'review'   and new.publish_state = 'public' then admin
        when old.publish_state = 'public'   and new.publish_state = 'private' then true
        when old.publish_state = 'private'  and new.publish_state = 'review' then true
        when old.publish_state = 'private'  and new.publish_state = 'public' then admin
        when new.publish_state = 'archived' then true
        when old.publish_state = 'archived' and new.publish_state = 'draft' then admin
        else false end;
      if not ok then
        raise exception '게시 상태를 %에서 %(으)로 바꿀 권한이 없거나 허용되지 않는 전환입니다.', old.publish_state, new.publish_state using errcode = '42501';
      end if;
      if new.publish_state = 'public' then
        new.approved_by := me; new.approved_at := now(); new.changed_since_approval := false;
      end if;
    elsif old.publish_state = 'public' and not admin and (
         new.deposit_krw is distinct from old.deposit_krw or new.rent_krw is distinct from old.rent_krw
      or new.mgmt_krw is distinct from old.mgmt_krw or new.deposit_status <> old.deposit_status
      or new.rent_status <> old.rent_status or new.mgmt_status <> old.mgmt_status
      or new.move_in_kind <> old.move_in_kind or new.move_in_date is distinct from old.move_in_date
      or new.description is distinct from old.description or new.title is distinct from old.title) then
      -- 확인된 조건 변경은 즉시 반영하되, 관리자 사후 검토 대상으로 표시
      new.changed_since_approval := true;
    end if;

    -- 모집 상태 전환
    if new.recruit_state <> old.recruit_state then
      ok := case
        when old.recruit_state = 'recruiting'  and new.recruit_state in ('negotiating', 'contracted', 'withdrawn', 'hold') then true
        when old.recruit_state = 'negotiating' and new.recruit_state in ('recruiting', 'contracted', 'withdrawn', 'hold') then true
        when old.recruit_state = 'hold'        and new.recruit_state in ('recruiting', 'negotiating', 'withdrawn') then true
        when old.recruit_state = 'withdrawn'   and new.recruit_state = 'recruiting' then admin
        else false end;
      if not ok then
        raise exception '모집 상태를 %에서 %(으)로 바꿀 수 없습니다.', old.recruit_state, new.recruit_state using errcode = 'P0001';
      end if;
      if new.recruit_state = 'contracted' then new.contracted_at := now(); end if;
      if new.recruit_state = 'withdrawn' then new.withdrawn_at := now(); end if;
      if new.recruit_state <> 'hold' then new.hold_reason := null; end if;
    end if;
  end if;

  -- 이미 계약된 공간은 다른 모집건에서 모집 중이 될 수 없다
  if new.recruit_state in ('recruiting', 'negotiating', 'contracted') and new.publish_state <> 'archived' then
    conflict := bsn.listing_conflicts(new.id);
    if conflict is not null then
      raise exception '이 모집건의 공간이 이미 계약된 모집건(%)에 포함되어 있습니다.', conflict using errcode = 'P0001';
    end if;
  end if;

  -- 확인 기록: 확인 시각이 바뀌면 확인자와 다음 확인 예정일을 서버가 기록
  if tg_op = 'INSERT' or new.last_verified_at is distinct from old.last_verified_at then
    if new.last_verified_at is not null then
      if new.last_verified_at > now() + interval '5 minutes' then
        raise exception '확인 시각은 미래일 수 없습니다.' using errcode = 'P0001';
      end if;
      new.verified_by := me;
      new.next_verify_due := new.last_verified_at + make_interval(days => st.recheck_interval_days);
    end if;
  elsif tg_op = 'UPDATE' then
    new.verified_by := old.verified_by;
  end if;

  -- 공개 전환 시 최소 필수값 (세부 표시 항목 검증은 앱의 publish 검증에서 수행)
  if new.publish_state = 'public' and (tg_op = 'INSERT' or old.publish_state <> 'public') then
    if new.deposit_status <> 'entered' or new.rent_status <> 'entered' and new.deal_type = '월세' then
      raise exception '보증금과 월 임대료는 확인된 금액이 있어야 공개할 수 있습니다.' using errcode = 'P0001';
    end if;
    if not new.ad_mandate_confirmed then
      raise exception '광고 의뢰 확인 전에는 공개할 수 없습니다.' using errcode = 'P0001';
    end if;
    if new.last_verified_at is null then
      raise exception '조건 확인 기록이 없으면 공개할 수 없습니다.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from bsn.listing_spaces where listing_id = new.id) then
      raise exception '공간이 연결되지 않은 모집건은 공개할 수 없습니다.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger t_listing_guard before insert or update on bsn.listings for each row execute function bsn.listing_guard();

-- 모집건 상태 변화의 후속 처리 (같은 트랜잭션)
create function bsn.building_primary(bid text) returns uuid
language sql stable security definer set search_path = bsn, public as $$
  select staff_id from bsn.building_assignments where building_id = bid and kind = 'primary'
$$;

create function bsn.listing_after_update() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare
  o record; c record; q record;
  owner uuid := bsn.building_primary(new.building_id);
  label text;
  remaining int;
begin
  if new.recruit_state = old.recruit_state or new.recruit_state not in ('contracted', 'withdrawn') then
    return null;
  end if;
  select coalesce(new.title, string_agg(s.floor_label || coalesce(' ' || s.unit_name, ''), '·' order by s.floor_order))
    into label from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = new.id;

  -- 계약 확정: 겹치는 공간을 포함한 다른 모집건을 재확인 보류로 전환
  if new.recruit_state = 'contracted' then
    for o in
      select distinct l.id from bsn.listing_spaces ls
      join bsn.listing_spaces os on os.space_id = ls.space_id and os.listing_id <> ls.listing_id
      join bsn.listings l on l.id = os.listing_id
      where ls.listing_id = new.id and l.recruit_state in ('recruiting', 'negotiating')
      order by l.id
    loop
      update bsn.listings set recruit_state = 'hold',
        hold_reason = '겹치는 공간 계약 완료 (' || new.id || ')'
      where id = o.id;
      insert into bsn.tasks (kind, title, building_id, listing_id, assigned_to, note)
      values ('recheck_listing', o.id || ' 재확인 필요: 겹치는 모집건 ' || new.id || ' 계약 완료', new.building_id, o.id, owner,
              '공간 일부가 계약되었습니다. 남은 공간 기준으로 조건을 다시 확인하거나 모집을 철회하세요.');
    end loop;
  end if;

  -- 외부 광고와 인쇄물 정리 작업 생성 (사이트 상태 변경이 외부 광고를 자동 중지하지 않음)
  for c in select * from bsn.campaigns
    where active and is_external_ad and (listing_id = new.id or (listing_id is null and building_id = new.building_id))
  loop
    insert into bsn.tasks (kind, title, building_id, listing_id, campaign_id, assigned_to, note)
    values ('stop_external_ads', '외부 광고 확인·중지: ' || c.name, new.building_id, new.id, c.id, owner,
            coalesce(label, new.id) || ' 모집이 ' || case new.recruit_state when 'contracted' then '계약 완료' else '철회' end ||
            '되었습니다. 광고 플랫폼에서 직접 중지하거나 소재를 변경해야 합니다.');
  end loop;
  for q in select * from bsn.qr_links where active and listing_id = new.id loop
    insert into bsn.tasks (kind, title, building_id, listing_id, qr_code, assigned_to, note)
    values ('remove_print', '인쇄물 정리: ' || q.code || ' (' || q.placement || ')', new.building_id, new.id, q.code, owner,
            '이 QR 은 종료된 모집건으로 연결됩니다. 방문자에게 종료 안내가 표시되지만 현장 인쇄물 교체·회수가 필요합니다.');
  end loop;

  select count(*) into remaining from bsn.listings
  where building_id = new.building_id and recruit_state in ('recruiting', 'negotiating') and publish_state = 'public';
  if remaining = 0 then
    insert into bsn.tasks (kind, title, building_id, assigned_to, note)
    values ('building_vacancy_cleared', new.building_id || ' 공개 모집 공간 없음', new.building_id, owner,
            '전체 임대 목록에서 제외되었습니다. 현수막·건물용 QR·건물주 공유 링크 안내 문구와 건물 소개 유지 권한을 확인하세요.');
  end if;
  return null;
end $$;
create trigger t_listing_after_update after update on bsn.listings for each row execute function bsn.listing_after_update();

-- 공간 연결 변경 시에도 계약된 공간 중복 금지
create function bsn.listing_spaces_guard() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare l bsn.listings; s bsn.spaces;
begin
  select * into l from bsn.listings where id = new.listing_id;
  select * into s from bsn.spaces where id = new.space_id;
  if l.building_id <> s.building_id then
    raise exception '모집건과 공간은 같은 건물이어야 합니다.' using errcode = 'P0001';
  end if;
  if l.recruit_state = 'contracted' then
    raise exception '계약 완료된 모집건의 공간 구성은 바꿀 수 없습니다.' using errcode = 'P0001';
  end if;
  if l.recruit_state in ('recruiting', 'negotiating') and exists (
    select 1 from bsn.listing_spaces os join bsn.listings o on o.id = os.listing_id
    where os.space_id = new.space_id and o.id <> l.id and o.recruit_state = 'contracted' and o.publish_state <> 'archived') then
    raise exception '이미 계약된 공간입니다.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger t_ls_guard before insert or update on bsn.listing_spaces for each row execute function bsn.listing_spaces_guard();

create function bsn.listing_spaces_lock() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
begin
  if exists (select 1 from bsn.listings where id = old.listing_id and publish_state = 'public') and not bsn.is_admin() then
    -- 공개 중 공간 구성 변경은 사후 검토 대상
    update bsn.listings set changed_since_approval = true where id = old.listing_id;
  end if;
  if exists (select 1 from bsn.listings where id = old.listing_id and recruit_state = 'contracted') then
    raise exception '계약 완료된 모집건의 공간 구성은 바꿀 수 없습니다.' using errcode = 'P0001';
  end if;
  return old;
end $$;
create trigger t_ls_lock before delete on bsn.listing_spaces for each row execute function bsn.listing_spaces_lock();

-- 모집 상태 변경 진입점: 관련 공간 행을 먼저 잠가 동시 계약을 직렬화한다
create function bsn.set_recruit_state(lid text, new_state bsn.recruit_state, reason text default null) returns void
language plpgsql security invoker set search_path = bsn, public as $$
begin
  perform 1 from bsn.spaces s
  where s.id in (select os.space_id from bsn.listing_spaces ls
                 join bsn.listing_spaces os on os.space_id = ls.space_id
                 where ls.listing_id = lid
                 union select space_id from bsn.listing_spaces where listing_id = lid)
  order by s.id for update;
  update bsn.listings set recruit_state = new_state,
    hold_reason = case when new_state = 'hold' then coalesce(reason, hold_reason) else null end
  where id = lid;
  if not found then
    raise exception '모집건을 찾을 수 없거나 수정 권한이 없습니다.' using errcode = '42501';
  end if;
end $$;

-- ───────────────────────── 건물 상태 규칙 ─────────────────────────
create function bsn.building_guard() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare admin boolean := bsn.is_admin(); me uuid := bsn.current_staff_id(); ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.publish_state not in ('draft', 'review') then
      raise exception '새 건물은 초안 또는 검토 대기로만 등록할 수 있습니다.' using errcode = 'P0001';
    end if;
    new.approved_by := null; new.approved_at := null; new.created_by := coalesce(new.created_by, me);
    return new;
  end if;
  if new.id <> old.id then raise exception '건물 ID 는 변경할 수 없습니다.' using errcode = 'P0001'; end if;
  new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  if new.publish_state <> old.publish_state then
    ok := case
      when old.publish_state = 'draft'   and new.publish_state = 'review' then true
      when old.publish_state = 'review'  and new.publish_state = 'draft' then true
      when old.publish_state in ('review', 'private') and new.publish_state = 'public' then admin
      when old.publish_state = 'public'  and new.publish_state = 'private' then true
      when old.publish_state = 'private' and new.publish_state = 'review' then true
      when new.publish_state = 'archived' then admin
      when old.publish_state = 'archived' and new.publish_state = 'draft' then admin
      else false end;
    if not ok then
      raise exception '건물 게시 상태를 %에서 %(으)로 바꿀 권한이 없거나 허용되지 않는 전환입니다.', old.publish_state, new.publish_state using errcode = '42501';
    end if;
    if new.publish_state = 'public' then
      if new.mandate_status <> 'active' then
        raise exception '의뢰가 종료된 건물은 공개할 수 없습니다.' using errcode = 'P0001';
      end if;
      new.approved_by := me; new.approved_at := now();
    end if;
  end if;
  if new.mandate_status <> old.mandate_status then
    if not admin then
      raise exception '의뢰 상태 변경은 운영 관리자만 할 수 있습니다.' using errcode = '42501';
    end if;
    if new.mandate_status = 'ended' then
      new.mandate_ended_at := now();
      if not new.intro_allowed and new.publish_state = 'public' then new.publish_state := 'private'; end if;
    end if;
  end if;
  return new;
end $$;
create trigger t_building_guard before insert or update on bsn.buildings for each row execute function bsn.building_guard();

create function bsn.building_after_update() returns trigger
language plpgsql security definer set search_path = bsn, public as $$
declare l record; q record; c record; owner uuid := bsn.building_primary(new.id);
begin
  if new.mandate_status = 'ended' and old.mandate_status <> 'ended' then
    for l in select id from bsn.listings where building_id = new.id and recruit_state in ('recruiting', 'negotiating', 'hold') order by id loop
      update bsn.listings set recruit_state = 'withdrawn' where id = l.id;
    end loop;
    for q in select * from bsn.qr_links where building_id = new.id and active and listing_id is null loop
      insert into bsn.tasks (kind, title, building_id, qr_code, assigned_to, note)
      values ('remove_print', '의뢰 종료 — 인쇄물 회수: ' || q.code, new.id, q.code, owner,
              '기존 QR 은 종료 안내로 연결되며 다른 건물로 연결되지 않습니다. 현장 현수막·안내문을 회수하세요.');
    end loop;
    for c in select * from bsn.campaigns where active and building_id = new.id loop
      insert into bsn.tasks (kind, title, building_id, campaign_id, assigned_to, note)
      values ('stop_external_ads', '의뢰 종료 — 광고 중지: ' || c.name, new.id, c.id, owner, '외부 플랫폼에서 직접 중지해야 합니다.');
    end loop;
    insert into bsn.tasks (kind, title, building_id, assigned_to, note)
    values ('mandate_ended', new.id || ' 의뢰 종료 처리', new.id, owner,
            '공개 권한, 사진·도면 사용 권한, 건물주 공유 링크 안내를 확인하세요.');
  end if;
  return null;
end $$;
create trigger t_building_after_update after update on bsn.buildings for each row execute function bsn.building_after_update();

-- ───────────────────────── 공개 노출 판단 (단일 정의) ─────────────────────────
create view bsn.v_listing_state as
select l.id, l.building_id,
  (l.next_verify_due is not null and now() > l.next_verify_due) as verify_overdue,
  (s.auto_hide_stale and l.next_verify_due is not null
     and now() > l.next_verify_due + make_interval(days => s.recheck_grace_days)) as stale_hidden,
  (l.ad_mandate_valid_until is not null and l.ad_mandate_valid_until < current_date) as mandate_expired,
  (l.publish_state = 'public' and l.recruit_state in ('recruiting', 'negotiating')
     and b.publish_state = 'public' and b.mandate_status = 'active' and l.ad_mandate_confirmed
     and (l.ad_mandate_valid_until is null or l.ad_mandate_valid_until >= current_date)
     and not (s.auto_hide_stale and l.next_verify_due is not null
              and now() > l.next_verify_due + make_interval(days => s.recheck_grace_days))) as is_live
from bsn.listings l join bsn.buildings b on b.id = l.building_id cross join bsn.settings s;

-- ───────────────────────── 공개 뷰 (승인된 공개 필드만) ─────────────────────────
-- 뷰 소유자 권한으로 실행되어 기본 테이블 RLS 를 우회하므로, 컬럼과 조건을 여기서 엄격히 제한한다.
create view bsn.pub_settings as
select service_name, brokerage_name, brokerage_address, brokerage_phone, brokerage_reg_no,
       brokerage_representative, kakao_channel_url, business_hours_note,
       privacy_policy_confirmed, privacy_consent_version, inquiry_retention_days,
       privacy_controller_note, privacy_processors_note
from bsn.settings;

create view bsn.pub_listings as
select l.id, l.building_id, l.title, l.space_type, l.deal_type,
  l.deposit_status, l.deposit_krw, l.rent_status, l.rent_krw, l.rent_vat,
  l.mgmt_status, l.mgmt_krw, l.mgmt_vat, l.mgmt_basis, l.mgmt_included, l.mgmt_excluded,
  l.price_negotiable, l.move_in_kind, l.move_in_date, l.allowed_use_note, l.permit_check, l.permit_check_note,
  l.description, l.recruit_state, l.accept_inquiries_while_negotiating,
  l.last_verified_at, l.ad_mandate_valid_until,
  agg.exclusive_area_m2, agg.contract_area_m2, agg.space_count, agg.floor_min, agg.floor_labels
from bsn.listings l
join bsn.v_listing_state vs on vs.id = l.id and vs.is_live
join lateral (
  select sum(s.exclusive_area_m2) as exclusive_area_m2,
         case when bool_and(s.contract_area_m2 is not null) then sum(s.contract_area_m2) end as contract_area_m2,
         count(*)::int as space_count, min(s.floor_order) as floor_min,
         string_agg(s.floor_label || coalesce(' ' || s.unit_name, ''), ' · ' order by s.floor_order, s.unit_name) as floor_labels
  from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = l.id
) agg on agg.space_count > 0;

create view bsn.pub_buildings as
select b.id, b.name, b.address_display, b.region_sido, b.region_sigungu, b.region_dong, b.lat, b.lng,
  b.floors_above, b.floors_below, b.approval_date, b.approval_date_kind, b.register_use, b.structure,
  b.parking_count, b.parking_note, b.elevator_count, b.restroom_note, b.violation, b.relationship,
  b.features, b.transport_note, b.surroundings_note, b.naver_map_url, b.kakao_map_url,
  b.intro_allowed, b.seo_title, b.seo_description, b.is_sample, b.updated_at,
  (select count(*)::int from bsn.pub_listings pl where pl.building_id = b.id) as live_listing_count,
  (select count(distinct ls.space_id)::int from bsn.pub_listings pl join bsn.listing_spaces ls on ls.listing_id = pl.id
    where pl.building_id = b.id) as live_space_count,
  (select max(pl.last_verified_at) from bsn.pub_listings pl where pl.building_id = b.id) as last_verified_at,
  -- 광고 표시 가능한 자격(개업·소속공인중개사)의 담당자만 노출. 중개보조원은 표시하지 않음.
  (select jsonb_build_object('name', st.name, 'phone', st.public_phone)
     from bsn.building_assignments a join bsn.staff st on st.id = a.staff_id
    where a.building_id = b.id and a.kind = 'primary' and st.status = 'active'
      and st.license in ('broker_owner', 'broker_affiliated')) as public_agent
from bsn.buildings b
where b.publish_state = 'public'
  and (b.intro_allowed or exists (select 1 from bsn.pub_listings pl where pl.building_id = b.id));

-- 종료 안내용 최소 정보: 공개 상세가 없는 건물·모집건 링크에 "종료/없음"만 알린다
create view bsn.pub_building_stub as
select b.id, (b.mandate_status = 'ended') as mandate_ended,
       exists (select 1 from bsn.pub_buildings pb where pb.id = b.id) as has_public_page
from bsn.buildings b
where b.approved_at is not null;

create view bsn.pub_listing_stub as
select l.id, l.building_id, coalesce(vs.is_live, false) as is_live,
  case when l.approved_at is not null then
    (select string_agg(s.floor_label || coalesce(' ' || s.unit_name, ''), ' · ' order by s.floor_order)
       from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = l.id) end as floor_labels
from bsn.listings l join bsn.v_listing_state vs on vs.id = l.id;

create view bsn.pub_spaces as
select distinct s.id, s.building_id, s.floor_label, s.floor_order, s.unit_name, s.exclusive_area_m2, s.contract_area_m2,
  s.direction, s.restroom_note, s.spec_note
from bsn.spaces s
join bsn.listing_spaces ls on ls.space_id = s.id
join bsn.pub_listings pl on pl.id = ls.listing_id;

create view bsn.pub_listing_spaces as
select ls.listing_id, ls.space_id from bsn.listing_spaces ls join bsn.pub_listings pl on pl.id = ls.listing_id;

create view bsn.pub_media as
select m.id, m.building_id, m.space_id, m.kind, m.category, m.caption, m.shot_date, m.sort_order,
  m.width, m.height, m.mime, m.video_url, m.is_representative, m.is_sample, m.public_key
from bsn.media m
join bsn.pub_buildings b on b.id = m.building_id
where m.visibility = 'public' and m.usage_rights <> 'unconfirmed'
  and (m.kind not in ('floorplan', 'document') or m.privacy_reviewed)
  and (m.kind = 'video_link' or m.public_key is not null)
  and (m.space_id is null or exists (select 1 from bsn.pub_spaces ps where ps.id = m.space_id));

create view bsn.pub_qr as
select q.code, q.building_id, q.listing_id, q.placement, q.active,
  coalesce(c.utm_source, 'building') as utm_source, coalesce(c.utm_medium, 'qr') as utm_medium,
  coalesce(c.utm_campaign, q.building_id) as utm_campaign, coalesce(c.utm_content, q.placement::text) as utm_content
from bsn.qr_links q left join bsn.campaigns c on c.id = q.campaign_id;

-- ───────────────────────── 문의 접수 (단일 트랜잭션) ─────────────────────────
create function bsn.pick_assignee(bid text, out staff_id uuid, out reason text)
language plpgsql stable security definer set search_path = bsn, public as $$
declare p record;
begin
  if bid is not null then
    select st.id, st.available, st.backup_staff_id into p
      from bsn.building_assignments a join bsn.staff st on st.id = a.staff_id
     where a.building_id = bid and a.kind = 'primary' and st.status = 'active';
    if p.id is not null and p.available then staff_id := p.id; reason := '건물 주 담당자'; return; end if;
    select st.id into staff_id from bsn.building_assignments a join bsn.staff st on st.id = a.staff_id
     where a.building_id = bid and a.kind = 'backup' and st.status = 'active' and st.available order by a.assigned_at limit 1;
    if staff_id is not null then reason := '건물 대체 담당자 (주 담당 부재)'; return; end if;
    if p.backup_staff_id is not null then
      select st.id into staff_id from bsn.staff st where st.id = p.backup_staff_id and st.status = 'active' and st.available;
      if staff_id is not null then reason := '주 담당자의 대체 담당자'; return; end if;
    end if;
  end if;
  select st.id into staff_id from bsn.settings se join bsn.team_members tm on tm.team_id = se.general_team_id
    join bsn.staff st on st.id = tm.staff_id
   where st.status = 'active' and st.available
   order by (select count(*) from bsn.inquiries i where i.assigned_to = st.id and i.status not in ('contracted', 'closed')), st.created_at
   limit 1;
  if staff_id is not null then reason := case when bid is null then '일반 상담 지정 팀' else '담당자 부재 → 지정 팀' end; return; end if;
  select st.id into staff_id from bsn.staff st where st.role = 'admin' and st.status = 'active'
   order by st.available desc, st.created_at limit 1;
  if staff_id is not null then reason := '배정 가능 인원 없음 → 운영 관리자'; end if;
end $$;

create function bsn.submit_inquiry(p jsonb, out inquiry_number text, out replayed boolean)
language plpgsql security definer set search_path = bsn, public as $$
declare
  k uuid := (p ->> 'idempotency_key')::uuid;
  v_kind bsn.inquiry_kind := (p ->> 'kind')::bsn.inquiry_kind;
  v_building text := nullif(p ->> 'building_id', '');
  v_listing text := nullif(p ->> 'listing_id', '');
  v_qr text := nullif(p ->> 'qr_code', '');
  st bsn.settings;
  pl bsn.pub_listings;
  new_id uuid;
  a record;
begin
  select number into inquiry_number from bsn.inquiries where idempotency_key = k;
  if found then replayed := true; return; end if;

  select * into st from bsn.settings;
  if coalesce(p ->> 'consent_version', '') <> st.privacy_consent_version then
    raise exception 'consent_version_mismatch' using errcode = 'P0002';
  end if;
  if coalesce(p ->> 'contact_phone', '') = '' and coalesce(p ->> 'contact_email', '') = '' then
    raise exception 'contact_required' using errcode = 'P0002';
  end if;

  if v_listing is not null then
    select * into pl from bsn.pub_listings where id = v_listing;
    if pl.id is null then raise exception 'listing_not_available' using errcode = 'P0002'; end if;
    if pl.recruit_state = 'negotiating' and not pl.accept_inquiries_while_negotiating then
      raise exception 'listing_not_accepting' using errcode = 'P0002';
    end if;
    if v_building is not null and v_building <> pl.building_id then
      raise exception 'listing_building_mismatch' using errcode = 'P0002';
    end if;
    v_building := pl.building_id;
  end if;
  if v_building is not null and not exists (select 1 from bsn.pub_buildings where id = v_building) then
    raise exception 'building_not_available' using errcode = 'P0002';
  end if;
  if v_kind = 'listing' and v_listing is null then raise exception 'listing_required' using errcode = 'P0002'; end if;
  if v_kind in ('building', 'visit_request') and v_building is null then raise exception 'building_required' using errcode = 'P0002'; end if;
  if v_kind = 'general' and v_building is not null then v_kind := 'building'; end if;
  if v_qr is not null and not exists (select 1 from bsn.qr_links where code = v_qr) then v_qr := null; end if;

  begin
    insert into bsn.inquiries (number, idempotency_key, kind, building_id, listing_id,
      contact_phone, contact_email, contact_name, contact_phone_hash, desired_use, desired_area, desired_move_in,
      message, visit_preference, consent_required_at, consent_version, marketing_consent, marketing_consent_at,
      first_touch, last_touch, landing_path, qr_code)
    values ('INQ-' || to_char(now() at time zone 'Asia/Seoul', 'YYMMDD') || '-' || lpad(nextval('bsn.inquiry_no_seq')::text, 5, '0'),
      k, v_kind, v_building, v_listing,
      nullif(p ->> 'contact_phone', ''), nullif(p ->> 'contact_email', ''), nullif(p ->> 'contact_name', ''),
      nullif(p ->> 'contact_phone_hash', ''), nullif(p ->> 'desired_use', ''), nullif(p ->> 'desired_area', ''),
      nullif(p ->> 'desired_move_in', ''), nullif(p ->> 'message', ''), nullif(p ->> 'visit_preference', ''),
      now(), st.privacy_consent_version, coalesce((p ->> 'marketing_consent')::boolean, false),
      case when coalesce((p ->> 'marketing_consent')::boolean, false) then now() end,
      p -> 'first_touch', p -> 'last_touch', left(p ->> 'landing_path', 300), v_qr)
    returning id, number into new_id, inquiry_number;
  exception when unique_violation then
    select number into inquiry_number from bsn.inquiries where idempotency_key = k;
    replayed := true; return;
  end;

  insert into bsn.inquiry_events (inquiry_id, kind, to_value, note) values (new_id, 'created', 'new', v_kind::text);

  select * into a from bsn.pick_assignee(v_building);
  if a.staff_id is not null then
    update bsn.inquiries set assigned_to = a.staff_id, assigned_reason = a.reason, status = 'assigned' where id = new_id;
    insert into bsn.inquiry_events (inquiry_id, kind, to_value, note) values (new_id, 'assigned', a.staff_id::text, a.reason);
    insert into bsn.notifications (inquiry_id, recipient_staff_id) values (new_id, a.staff_id);
  else
    insert into bsn.notifications (inquiry_id, recipient_staff_id) values (new_id, null);
  end if;
  replayed := false;
end $$;

create function bsn.inquiry_status_guard() returns trigger language plpgsql as $$
begin
  if new.status <> old.status then
    if new.status not in ('new', 'assigned') and old.first_response_at is null then new.first_response_at := now(); end if;
    if new.status = 'visit_done' and new.visit_done_at is null then new.visit_done_at := now(); end if;
  end if;
  return new;
end $$;
create trigger t_inq_status before update on bsn.inquiries for each row execute function bsn.inquiry_status_guard();

-- 알림 아웃박스 처리 (개인정보 없이 접수번호·건물만 전달)
create function bsn.claim_notifications(max_items int default 20)
returns table (id bigint, inquiry_number text, building_id text, building_name text, kind bsn.inquiry_kind,
               recipient_name text, recipient_email text, attempts int)
language sql security definer set search_path = bsn, public as $$
  with c as (
    select n.id from bsn.notifications n
    where n.status in ('pending', 'failed') and n.next_attempt_at <= now() and n.attempts < 8
    order by n.id limit max_items for update skip locked)
  update bsn.notifications n set attempts = n.attempts + 1,
    next_attempt_at = now() + make_interval(mins => least(240, (5 * power(2, n.attempts))::int))
  from c, bsn.inquiries i left join bsn.buildings b on b.id = i.building_id
  where n.id = c.id and i.id = n.inquiry_id
  returning n.id, i.number, i.building_id, b.name, i.kind,
    (select name from bsn.staff where id = n.recipient_staff_id),
    (select email from bsn.staff where id = n.recipient_staff_id), n.attempts
$$;

create function bsn.finish_notification(nid bigint, ok boolean, err text default null) returns void
language sql security definer set search_path = bsn, public as $$
  update bsn.notifications set status = case when ok then 'sent'::bsn.notify_status else 'failed'::bsn.notify_status end,
    sent_at = case when ok then now() end, last_error = left(err, 300)
  where id = nid
$$;

create function bsn.retry_notification(nid bigint) returns void
language plpgsql security definer set search_path = bsn, public as $$
begin
  if not exists (select 1 from bsn.notifications n join bsn.inquiries i on i.id = n.inquiry_id
                 where n.id = nid and bsn.can_see_inquiry(i.assigned_to, i.building_id)) then
    raise exception '권한이 없습니다.' using errcode = '42501';
  end if;
  update bsn.notifications set status = 'pending', next_attempt_at = now(), attempts = 0 where id = nid and status <> 'sent';
end $$;

-- ───────────────────────── 요청 빈도 제한 ─────────────────────────
create function bsn.rate_limit_hit(rkey text, max_hits int, window_seconds int) returns boolean
language plpgsql security definer set search_path = bsn, public as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / window_seconds) * window_seconds); h int;
begin
  insert into bsn.rate_limits (key, window_start, hits) values (left(rkey, 200), w, 1)
  on conflict (key, window_start) do update set hits = bsn.rate_limits.hits + 1
  returning hits into h;
  if random() < 0.01 then delete from bsn.rate_limits where window_start < now() - interval '1 day'; end if;
  return h <= max_hits;
end $$;

-- ───────────────────────── 인증 보조 함수 (앱 서버 전용) ─────────────────────────
create function bsn.auth_lookup(p_email text)
returns table (id uuid, role bsn.staff_role, status bsn.staff_status, password_hash text, mfa_enabled boolean)
language sql stable security definer set search_path = bsn, public as $$
  select id, role, status, password_hash, mfa_enabled from bsn.staff where email = lower(p_email)
$$;

create function bsn.auth_create_session(p_staff uuid, p_token_hash text, p_mfa boolean, p_hours int) returns void
language sql security definer set search_path = bsn, public as $$
  delete from bsn.sessions where expires_at < now();
  insert into bsn.sessions (token_hash, staff_id, mfa_verified, expires_at)
  select p_token_hash, p_staff, p_mfa, now() + make_interval(hours => least(p_hours, 24))
  where exists (select 1 from bsn.staff where id = p_staff and status = 'active');
$$;

create function bsn.auth_session(p_token_hash text)
returns table (staff_id uuid, email text, name text, role bsn.staff_role, mfa_enabled boolean, mfa_verified boolean, expires_at timestamptz)
language sql stable security definer set search_path = bsn, public as $$
  select st.id, st.email, st.name, st.role, st.mfa_enabled, s.mfa_verified, s.expires_at
  from bsn.sessions s join bsn.staff st on st.id = s.staff_id
  where s.token_hash = p_token_hash and s.expires_at > now() and st.status = 'active'
$$;

create function bsn.auth_mfa_secret(p_token_hash text) returns text
language sql stable security definer set search_path = bsn, public as $$
  select st.mfa_secret_enc from bsn.sessions s join bsn.staff st on st.id = s.staff_id
  where s.token_hash = p_token_hash and s.expires_at > now() and st.status = 'active'
$$;

create function bsn.auth_set_mfa_secret(p_token_hash text, p_secret_enc text) returns boolean
language plpgsql security definer set search_path = bsn, public as $$
declare sid uuid;
begin
  select s.staff_id into sid from bsn.sessions s join bsn.staff st on st.id = s.staff_id
  where s.token_hash = p_token_hash and s.expires_at > now() and st.status = 'active' and not st.mfa_enabled;
  if sid is null then return false; end if;
  update bsn.staff set mfa_secret_enc = p_secret_enc where id = sid;
  return true;
end $$;

create function bsn.auth_mark_mfa_verified(p_token_hash text) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare sid uuid; was boolean;
begin
  select s.staff_id, st.mfa_enabled into sid, was from bsn.sessions s join bsn.staff st on st.id = s.staff_id
  where s.token_hash = p_token_hash and s.expires_at > now() and st.mfa_secret_enc is not null;
  if sid is null then return; end if;
  update bsn.sessions set mfa_verified = true where token_hash = p_token_hash;
  if not was then
    update bsn.staff set mfa_enabled = true where id = sid;
    insert into bsn.staff_account_events (staff_id, actor_id, event) values (sid, sid, 'mfa_enrolled');
  end if;
end $$;

create function bsn.auth_delete_session(p_token_hash text) returns void
language sql security definer set search_path = bsn, public as $$
  delete from bsn.sessions where token_hash = p_token_hash
$$;

create function bsn.auth_invite_info(p_token_hash text)
returns table (staff_id uuid, email text, name text, role bsn.staff_role)
language sql stable security definer set search_path = bsn, public as $$
  select st.id, st.email, st.name, st.role from bsn.staff_invites i join bsn.staff st on st.id = i.staff_id
  where i.token_hash = p_token_hash and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    and st.status = 'invited'
$$;

create function bsn.auth_accept_invite(p_token_hash text, p_password_hash text) returns uuid
language plpgsql security definer set search_path = bsn, public as $$
declare sid uuid;
begin
  select i.staff_id into sid from bsn.staff_invites i join bsn.staff st on st.id = i.staff_id
  where i.token_hash = p_token_hash and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    and st.status = 'invited' for update of i;
  if sid is null then return null; end if;
  update bsn.staff_invites set accepted_at = now() where token_hash = p_token_hash;
  update bsn.staff set password_hash = p_password_hash, status = 'active', activated_at = now() where id = sid;
  insert into bsn.staff_account_events (staff_id, actor_id, event) values (sid, sid, 'activated');
  return sid;
end $$;

-- ───────────────────────── 관리자 전용 계정 관리 ─────────────────────────
create function bsn.require_admin() returns uuid
language plpgsql stable security definer set search_path = bsn, public as $$
begin
  if not bsn.is_admin() then raise exception '운영 관리자 권한(다중 인증 포함)이 필요합니다.' using errcode = '42501'; end if;
  return bsn.current_staff_id();
end $$;

create function bsn.admin_invite_staff(p_email text, p_name text, p_role bsn.staff_role, p_license bsn.license_type,
  p_token_hash text, p_days int default 7) returns uuid
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.require_admin(); sid uuid;
begin
  select id into sid from bsn.staff where email = lower(p_email);
  if sid is null then
    insert into bsn.staff (email, name, role, license) values (lower(p_email), p_name, p_role, p_license) returning id into sid;
  elsif exists (select 1 from bsn.staff where id = sid and status <> 'invited') then
    raise exception '이미 활성화된 계정입니다.' using errcode = 'P0001';
  end if;
  update bsn.staff_invites set revoked_at = now() where staff_id = sid and accepted_at is null and revoked_at is null;
  insert into bsn.staff_invites (staff_id, token_hash, invited_by, expires_at)
  values (sid, p_token_hash, me, now() + make_interval(days => least(p_days, 14)));
  insert into bsn.staff_account_events (staff_id, actor_id, event, detail)
  values (sid, me, 'invited', jsonb_build_object('role', p_role));
  return sid;
end $$;

create function bsn.admin_update_staff(p_id uuid, p_role bsn.staff_role, p_license bsn.license_type, p_backup uuid) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.require_admin(); old_role bsn.staff_role;
begin
  select role into old_role from bsn.staff where id = p_id;
  if p_id = me and p_role <> 'admin' then raise exception '자기 자신의 관리자 권한은 해제할 수 없습니다.' using errcode = 'P0001'; end if;
  update bsn.staff set role = p_role, license = p_license, backup_staff_id = p_backup where id = p_id;
  if old_role is distinct from p_role then
    insert into bsn.staff_account_events (staff_id, actor_id, event, detail)
    values (p_id, me, 'role_changed', jsonb_build_object('from', old_role, 'to', p_role));
    delete from bsn.sessions where staff_id = p_id;
  end if;
end $$;

-- 퇴사·휴직: 계정 회수 + 담당 건물·미처리 문의 재배정
create function bsn.admin_deactivate_staff(p_id uuid, p_status bsn.staff_status, p_reassign_to uuid) returns jsonb
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.require_admin(); nb int := 0; ni int := 0; r record;
begin
  if p_id = me then raise exception '자기 계정은 회수할 수 없습니다.' using errcode = 'P0001'; end if;
  if p_status not in ('suspended', 'left') then raise exception '잘못된 상태' using errcode = 'P0001'; end if;
  if p_reassign_to is not null and not exists (select 1 from bsn.staff where id = p_reassign_to and status = 'active') then
    raise exception '재배정 대상 직원이 활성 상태가 아닙니다.' using errcode = 'P0001';
  end if;
  if p_reassign_to is not null then
    for r in select building_id, kind from bsn.building_assignments where staff_id = p_id loop
      delete from bsn.building_assignments where building_id = r.building_id and staff_id = p_id;
      delete from bsn.building_assignments where building_id = r.building_id and staff_id = p_reassign_to;
      insert into bsn.building_assignments (building_id, staff_id, kind) values (r.building_id, p_reassign_to, r.kind);
      nb := nb + 1;
    end loop;
    for r in select id from bsn.inquiries where assigned_to = p_id and status not in ('contracted', 'closed') loop
      update bsn.inquiries set assigned_to = p_reassign_to, assigned_reason = '담당자 계정 회수에 따른 재배정' where id = r.id;
      insert into bsn.inquiry_events (inquiry_id, staff_id, kind, from_value, to_value, note)
      values (r.id, me, 'assigned', p_id::text, p_reassign_to::text, '담당자 계정 회수에 따른 재배정');
      ni := ni + 1;
    end loop;
    update bsn.tasks set assigned_to = p_reassign_to where assigned_to = p_id and status = 'open';
  end if;
  update bsn.staff set backup_staff_id = null where backup_staff_id = p_id;
  update bsn.staff set status = p_status, deactivated_at = now(), available = false where id = p_id;
  delete from bsn.sessions where staff_id = p_id;
  update bsn.staff_invites set revoked_at = now() where staff_id = p_id and accepted_at is null and revoked_at is null;
  insert into bsn.staff_account_events (staff_id, actor_id, event, detail)
  values (p_id, me, p_status::text, jsonb_build_object('reassigned_to', p_reassign_to, 'buildings', nb, 'inquiries', ni));
  return jsonb_build_object('buildings', nb, 'inquiries', ni);
end $$;

create function bsn.admin_reactivate_staff(p_id uuid) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.require_admin();
begin
  update bsn.staff set status = 'active', deactivated_at = null, available = true where id = p_id and status = 'suspended';
  if found then insert into bsn.staff_account_events (staff_id, actor_id, event) values (p_id, me, 'reactivated'); end if;
end $$;

create function bsn.admin_reset_mfa(p_id uuid) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.require_admin();
begin
  if p_id = me then raise exception '자기 계정의 다중 인증은 다른 관리자가 초기화해야 합니다.' using errcode = 'P0001'; end if;
  update bsn.staff set mfa_enabled = false, mfa_secret_enc = null where id = p_id;
  delete from bsn.sessions where staff_id = p_id;
  insert into bsn.staff_account_events (staff_id, actor_id, event) values (p_id, me, 'mfa_reset');
end $$;

create function bsn.staff_update_self(p_available boolean, p_public_phone text, p_backup uuid) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare me uuid := bsn.current_staff_id();
begin
  if me is null then raise exception '로그인이 필요합니다.' using errcode = '42501'; end if;
  update bsn.staff set available = p_available, public_phone = nullif(p_public_phone, ''), backup_staff_id = p_backup where id = me;
end $$;

-- 보유기간 경과 문의의 개인정보 익명화 (BSN 이 보유기간을 확정하기 전에는 아무것도 하지 않음)
create function bsn.anonymize_expired_inquiries() returns int
language plpgsql security definer set search_path = bsn, public as $$
declare days int; n int;
begin
  select inquiry_retention_days into days from bsn.settings;
  if days is null then return 0; end if;
  update bsn.inquiries set contact_phone = null, contact_email = null, contact_name = null, contact_phone_hash = null,
    message = null, desired_use = null, desired_area = null, desired_move_in = null, visit_preference = null,
    anonymized_at = now()
  where anonymized_at is null and status in ('contracted', 'closed') and updated_at < now() - make_interval(days => days);
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────── RLS ─────────────────────────
alter table bsn.settings enable row level security;
alter table bsn.staff enable row level security;
alter table bsn.staff_invites enable row level security;
alter table bsn.sessions enable row level security;
alter table bsn.teams enable row level security;
alter table bsn.team_members enable row level security;
alter table bsn.staff_account_events enable row level security;
alter table bsn.buildings enable row level security;
alter table bsn.building_private enable row level security;
alter table bsn.building_assignments enable row level security;
alter table bsn.spaces enable row level security;
alter table bsn.listings enable row level security;
alter table bsn.listing_private enable row level security;
alter table bsn.listing_spaces enable row level security;
alter table bsn.media enable row level security;
alter table bsn.campaigns enable row level security;
alter table bsn.qr_links enable row level security;
alter table bsn.inquiries enable row level security;
alter table bsn.inquiry_events enable row level security;
alter table bsn.notifications enable row level security;
alter table bsn.tasks enable row level security;
alter table bsn.page_events enable row level security;
alter table bsn.owner_report_notes enable row level security;
alter table bsn.rate_limits enable row level security;
alter table bsn.audit_logs enable row level security;

-- 직원 공통: 로그인된 활성 직원
create policy staff_read on bsn.settings for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy admin_write on bsn.settings for update to bsn_staff using ((select bsn.is_admin())) with check ((select bsn.is_admin()));

create policy staff_read on bsn.staff for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy staff_read on bsn.teams for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy admin_write on bsn.teams for all to bsn_staff using ((select bsn.is_admin())) with check ((select bsn.is_admin()));
create policy staff_read on bsn.team_members for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy admin_write on bsn.team_members for all to bsn_staff using ((select bsn.is_admin())) with check ((select bsn.is_admin()));
create policy admin_read on bsn.staff_account_events for select to bsn_staff using ((select bsn.is_admin()));
create policy admin_read on bsn.staff_invites for select to bsn_staff using ((select bsn.is_admin()));

-- 건물: 직원은 전체 조회, 수정은 관리자·배정 담당자
create policy staff_read on bsn.buildings for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy staff_insert on bsn.buildings for insert to bsn_staff with check ((select bsn.current_staff_id()) is not null);
create policy assigned_update on bsn.buildings for update to bsn_staff using (bsn.can_edit_building(id)) with check (bsn.can_edit_building(id));

create policy assigned_all on bsn.building_private for select to bsn_staff using (bsn.can_edit_building(building_id));
create policy assigned_update on bsn.building_private for update to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));

create policy staff_read on bsn.building_assignments for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy admin_write on bsn.building_assignments for all to bsn_staff using ((select bsn.is_admin())) with check ((select bsn.is_admin()));

create policy staff_read on bsn.spaces for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_insert on bsn.spaces for insert to bsn_staff with check (bsn.can_edit_building(building_id));
create policy assigned_update on bsn.spaces for update to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));

create policy staff_read on bsn.listings for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_insert on bsn.listings for insert to bsn_staff with check (bsn.can_edit_building(building_id));
create policy assigned_update on bsn.listings for update to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));

create policy assigned_read on bsn.listing_private for select to bsn_staff
  using (exists (select 1 from bsn.listings l where l.id = listing_id and bsn.can_edit_building(l.building_id)));
create policy assigned_write on bsn.listing_private for all to bsn_staff
  using (exists (select 1 from bsn.listings l where l.id = listing_id and bsn.can_edit_building(l.building_id)))
  with check (exists (select 1 from bsn.listings l where l.id = listing_id and bsn.can_edit_building(l.building_id)));

create policy staff_read on bsn.listing_spaces for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_write on bsn.listing_spaces for all to bsn_staff
  using (exists (select 1 from bsn.listings l where l.id = listing_id and bsn.can_edit_building(l.building_id)))
  with check (exists (select 1 from bsn.listings l where l.id = listing_id and bsn.can_edit_building(l.building_id)));

create policy staff_read on bsn.media for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_write on bsn.media for all to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));

create policy staff_read on bsn.campaigns for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_write on bsn.campaigns for all to bsn_staff
  using ((select bsn.is_admin()) or (building_id is not null and bsn.can_edit_building(building_id)))
  with check ((select bsn.is_admin()) or (building_id is not null and bsn.can_edit_building(building_id)));

create policy staff_read on bsn.qr_links for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy assigned_insert on bsn.qr_links for insert to bsn_staff with check (bsn.can_edit_building(building_id));
create policy assigned_update on bsn.qr_links for update to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));

-- 문의: 관리자, 배정 담당자, 그 대체 담당자, 해당 건물 담당자만
create policy scoped_read on bsn.inquiries for select to bsn_staff using (bsn.can_see_inquiry(assigned_to, building_id));
create policy scoped_update on bsn.inquiries for update to bsn_staff using (bsn.can_see_inquiry(assigned_to, building_id))
  with check ((select bsn.is_admin()) or bsn.can_see_inquiry(assigned_to, building_id)
              or exists (select 1 from bsn.staff where id = assigned_to and status = 'active'));
create policy scoped_read on bsn.inquiry_events for select to bsn_staff
  using (exists (select 1 from bsn.inquiries i where i.id = inquiry_id and bsn.can_see_inquiry(i.assigned_to, i.building_id)));
create policy scoped_insert on bsn.inquiry_events for insert to bsn_staff
  with check (staff_id = (select bsn.current_staff_id()) and exists (select 1 from bsn.inquiries i where i.id = inquiry_id));
create policy scoped_read on bsn.notifications for select to bsn_staff
  using (exists (select 1 from bsn.inquiries i where i.id = inquiry_id and bsn.can_see_inquiry(i.assigned_to, i.building_id)));

create policy staff_read on bsn.tasks for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy staff_update on bsn.tasks for update to bsn_staff
  using ((select bsn.is_admin()) or assigned_to = (select bsn.current_staff_id()) or (building_id is not null and bsn.can_edit_building(building_id)))
  with check ((select bsn.current_staff_id()) is not null);
create policy staff_insert on bsn.tasks for insert to bsn_staff with check ((select bsn.current_staff_id()) is not null);

create policy staff_read on bsn.page_events for select to bsn_staff using ((select bsn.current_staff_id()) is not null);
create policy anon_insert on bsn.page_events for insert to bsn_anon with check (true);

create policy assigned_all on bsn.owner_report_notes for all to bsn_staff using (bsn.can_edit_building(building_id)) with check (bsn.can_edit_building(building_id));
create policy admin_read on bsn.audit_logs for select to bsn_staff using ((select bsn.is_admin()));
-- sessions, staff_invites(쓰기), rate_limits 에는 정책 없음 → 보안 정의자 함수로만 접근

-- ───────────────────────── 권한 부여 ─────────────────────────
grant usage on schema bsn to bsn_anon, bsn_staff;

grant select on bsn.pub_settings, bsn.pub_buildings, bsn.pub_building_stub, bsn.pub_listings, bsn.pub_listing_stub,
  bsn.pub_spaces, bsn.pub_listing_spaces, bsn.pub_media, bsn.pub_qr to bsn_anon, bsn_staff;
grant insert (kind, path, building_id, listing_id, qr_code, visitor_id, utm_source, utm_medium, utm_campaign, utm_content,
  referrer_host, is_bot, is_staff) on bsn.page_events to bsn_anon;
grant usage on sequence bsn.page_events_id_seq to bsn_anon;

grant execute on function bsn.submit_inquiry(jsonb), bsn.rate_limit_hit(text, int, int),
  bsn.auth_lookup(text), bsn.auth_create_session(uuid, text, boolean, int), bsn.auth_session(text),
  bsn.auth_mfa_secret(text), bsn.auth_set_mfa_secret(text, text), bsn.auth_mark_mfa_verified(text),
  bsn.auth_delete_session(text), bsn.auth_invite_info(text), bsn.auth_accept_invite(text, text),
  bsn.claim_notifications(int), bsn.finish_notification(bigint, boolean, text), bsn.anonymize_expired_inquiries()
  to bsn_anon;

grant execute on function bsn.current_staff_id(), bsn.is_admin(), bsn.can_edit_building(text), bsn.can_see_inquiry(uuid, text),
  bsn.set_recruit_state(text, bsn.recruit_state, text), bsn.listing_conflicts(text), bsn.building_primary(text),
  bsn.retry_notification(bigint), bsn.claim_notifications(int), bsn.finish_notification(bigint, boolean, text),
  bsn.admin_invite_staff(text, text, bsn.staff_role, bsn.license_type, text, int),
  bsn.admin_update_staff(uuid, bsn.staff_role, bsn.license_type, uuid),
  bsn.admin_deactivate_staff(uuid, bsn.staff_status, uuid), bsn.admin_reactivate_staff(uuid), bsn.admin_reset_mfa(uuid),
  bsn.staff_update_self(boolean, text, uuid), bsn.anonymize_expired_inquiries(), bsn.require_admin()
  to bsn_staff;

grant select on bsn.v_listing_state to bsn_staff;
grant select on bsn.settings, bsn.teams, bsn.team_members, bsn.buildings, bsn.building_private,
  bsn.building_assignments, bsn.spaces, bsn.listings, bsn.listing_private, bsn.listing_spaces, bsn.media,
  bsn.campaigns, bsn.qr_links, bsn.inquiries, bsn.inquiry_events, bsn.notifications, bsn.tasks, bsn.page_events,
  bsn.owner_report_notes, bsn.audit_logs, bsn.staff_account_events, bsn.staff_invites to bsn_staff;
-- 직원 테이블: 비밀번호 해시·MFA 비밀값 컬럼은 조회 불가
grant select (id, email, name, role, status, license, public_phone, available, backup_staff_id, mfa_enabled,
  created_at, activated_at, deactivated_at) on bsn.staff to bsn_staff;
revoke select on bsn.staff from bsn_staff;
grant select (id, email, name, role, status, license, public_phone, available, backup_staff_id, mfa_enabled,
  created_at, activated_at, deactivated_at) on bsn.staff to bsn_staff;

grant update (service_name, brokerage_name, brokerage_address, brokerage_phone, brokerage_reg_no, brokerage_representative,
  kakao_channel_url, business_hours_note, recheck_interval_days, recheck_grace_days, auto_hide_stale,
  response_target_minutes, inquiry_retention_days, privacy_policy_confirmed, privacy_consent_version,
  privacy_controller_note, privacy_processors_note, general_team_id) on bsn.settings to bsn_staff;
grant insert, delete on bsn.teams, bsn.team_members to bsn_staff;
grant insert, update on bsn.buildings, bsn.spaces, bsn.listings, bsn.qr_links, bsn.campaigns, bsn.tasks to bsn_staff;
grant update on bsn.building_private to bsn_staff;
grant insert, update on bsn.listing_private, bsn.owner_report_notes to bsn_staff;
grant insert, delete on bsn.listing_spaces, bsn.building_assignments to bsn_staff;
grant insert, update, delete on bsn.media to bsn_staff;
grant update (status, assigned_to, assigned_reason, is_valid, close_reason, visit_scheduled_at, visit_done_at,
  final_building_id, final_listing_id, contract_result) on bsn.inquiries to bsn_staff;
grant insert (inquiry_id, staff_id, kind, from_value, to_value, note) on bsn.inquiry_events to bsn_staff;
grant usage on all sequences in schema bsn to bsn_staff;
