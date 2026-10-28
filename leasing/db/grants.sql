-- 복구 후 재적용용 권한 (002·003 마이그레이션의 grant 부분과 동일). 여러 번 실행해도 안전.
set search_path = bsn, public;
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
grant execute on function bsn.assign_inquiry(uuid, uuid, text) to bsn_staff;
grant execute on function bsn.inquiry_duplicates(uuid) to bsn_staff;
