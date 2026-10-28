set search_path = bsn, public;

-- 문의 재배정: 현재 볼 수 있는 직원(또는 관리자)만, 활성 직원에게만. 이력·알림을 같은 트랜잭션에서 기록.
create function bsn.assign_inquiry(p_id uuid, p_staff uuid, p_note text default null) returns void
language plpgsql security definer set search_path = bsn, public as $$
declare i bsn.inquiries; me uuid := bsn.current_staff_id();
begin
  select * into i from bsn.inquiries where id = p_id for update;
  if i.id is null or not bsn.can_see_inquiry(i.assigned_to, i.building_id) then
    raise exception '이 문의를 배정할 권한이 없습니다.' using errcode = '42501';
  end if;
  if not exists (select 1 from bsn.staff where id = p_staff and status = 'active') then
    raise exception '활성 직원에게만 배정할 수 있습니다.' using errcode = 'P0001';
  end if;
  update bsn.inquiries set assigned_to = p_staff, assigned_reason = coalesce(p_note, '직원 재배정'),
    status = case when status = 'new' then 'assigned'::bsn.inquiry_status else status end
  where id = p_id;
  insert into bsn.inquiry_events (inquiry_id, staff_id, kind, from_value, to_value, note)
  values (p_id, me, 'assigned', i.assigned_to::text, p_staff::text, p_note);
  insert into bsn.notifications (inquiry_id, recipient_staff_id) values (p_id, p_staff);
end $$;
grant execute on function bsn.assign_inquiry(uuid, uuid, text) to bsn_staff;

-- 같은 연락처로 들어온 다른 문의 (자동 병합하지 않고 표시만). 볼 권한이 없는 문의는 번호만 노출하지 않고 건수만 센다.
create function bsn.inquiry_duplicates(p_id uuid)
returns table (id uuid, number text, status bsn.inquiry_status, created_at timestamptz, visible boolean)
language sql stable security definer set search_path = bsn, public as $$
  select o.id, case when bsn.can_see_inquiry(o.assigned_to, o.building_id) then o.number end, o.status, o.created_at,
         bsn.can_see_inquiry(o.assigned_to, o.building_id)
  from bsn.inquiries i join bsn.inquiries o on o.contact_phone_hash = i.contact_phone_hash and o.id <> i.id
  where i.id = p_id and i.contact_phone_hash is not null and bsn.can_see_inquiry(i.assigned_to, i.building_id)
  order by o.created_at desc
$$;
grant execute on function bsn.inquiry_duplicates(uuid) to bsn_staff;
