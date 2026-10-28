-- BSN 임대 (BSN Leasing) — 기본 스키마
-- 실행 주체: 소유자(owner) 계정. 앱 접속 계정(bsn_web)은 이 테이블들의 소유자가 아니며
-- 002_security.sql 의 역할/RLS 정책을 통해서만 접근한다.

create schema if not exists bsn;
set search_path = bsn, public;

-- 앱이 트랜잭션마다 전환하는 비로그인 역할
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'bsn_anon') then
    create role bsn_anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'bsn_staff') then
    create role bsn_staff nologin;
  end if;
end $$;

-- ───────────────────────── 열거형 ─────────────────────────
create type bsn.staff_role as enum ('admin', 'agent');
create type bsn.staff_status as enum ('invited', 'active', 'suspended', 'left');
-- 광고에 이름을 표시할 수 있는지 판단하기 위한 자격 구분 (중개보조원은 광고 표시 불가)
create type bsn.license_type as enum ('broker_owner', 'broker_affiliated', 'assistant', 'none');
create type bsn.relationship_type as enum ('managed', 'brokerage', 'managed_and_brokerage');
create type bsn.publish_state as enum ('draft', 'review', 'public', 'private', 'archived');
create type bsn.recruit_state as enum ('recruiting', 'negotiating', 'contracted', 'withdrawn', 'hold');
create type bsn.mandate_status as enum ('active', 'ended');
-- 금액 상태: 입력됨(0원 포함) / 없음·무료 / 미확인 / 미입력
create type bsn.amount_status as enum ('entered', 'free', 'unconfirmed', 'unentered');
create type bsn.vat_mode as enum ('separate', 'included', 'not_applicable', 'unconfirmed');
create type bsn.move_in_kind as enum ('immediate', 'date', 'negotiable', 'unconfirmed');
create type bsn.space_type as enum ('office', 'retail', 'medical', 'warehouse', 'whole_building', 'other');
create type bsn.media_kind as enum ('photo', 'floorplan', 'video_link', 'document');
create type bsn.media_category as enum ('exterior', 'entrance', 'lobby', 'common', 'interior', 'facility', 'floorplan', 'other');
create type bsn.media_visibility as enum ('public', 'internal');
create type bsn.usage_rights as enum ('bsn_owned', 'owner_permitted', 'unconfirmed');
create type bsn.inquiry_kind as enum ('listing', 'building', 'general', 'visit_request');
create type bsn.inquiry_status as enum ('new', 'assigned', 'contacted', 'visit_scheduled', 'visit_done', 'negotiating', 'contracted', 'closed');
create type bsn.qr_placement as enum ('front_banner', 'lobby_notice', 'brochure', 'other');
create type bsn.task_kind as enum ('stop_external_ads', 'remove_print', 'recheck_listing', 'building_vacancy_cleared', 'mandate_ended', 'other');
create type bsn.task_status as enum ('open', 'done', 'cancelled');
create type bsn.notify_status as enum ('pending', 'sent', 'failed');
create type bsn.assignment_kind as enum ('primary', 'backup');
create type bsn.violation_status as enum ('none', 'violation', 'unconfirmed');
create type bsn.permit_check as enum ('unchecked', 'confirmed_possible', 'confirmed_impossible', 'conditional');

-- ───────────────────────── 설정 ─────────────────────────
-- 단일 행 설정. 중개사무소 등록정보 등은 BSN 이 실제 등록 정보로 입력해야 한다 (자동 생성 금지).
create table bsn.settings (
  id boolean primary key default true check (id),
  service_name text not null default 'BSN 임대',
  brokerage_name text,
  brokerage_address text,
  brokerage_phone text,
  brokerage_reg_no text,
  brokerage_representative text,
  kakao_channel_url text check (kakao_channel_url is null or kakao_channel_url ~ '^https://'),
  business_hours_note text,
  recheck_interval_days int not null default 7 check (recheck_interval_days between 1 and 90),
  recheck_grace_days int not null default 3 check (recheck_grace_days between 0 and 60),
  auto_hide_stale boolean not null default true,
  response_target_minutes int not null default 30 check (response_target_minutes between 1 and 1440),
  inquiry_retention_days int check (inquiry_retention_days is null or inquiry_retention_days >= 1),
  privacy_policy_confirmed boolean not null default false,
  privacy_consent_version text not null default 'draft-0',
  privacy_controller_note text,
  privacy_processors_note text,
  general_team_id uuid,
  updated_at timestamptz not null default now()
);
insert into bsn.settings default values;

-- ───────────────────────── 직원 / 인증 ─────────────────────────
create table bsn.staff (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and length(email) <= 254),
  name text not null check (length(name) between 1 and 60),
  role bsn.staff_role not null default 'agent',
  status bsn.staff_status not null default 'invited',
  license bsn.license_type not null default 'none',
  public_phone text check (public_phone is null or length(public_phone) <= 30),
  available boolean not null default true,          -- 휴가·부재 시 false → 대체 담당자에게 배정
  backup_staff_id uuid references bsn.staff(id),
  password_hash text,
  mfa_secret_enc text,
  mfa_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  deactivated_at timestamptz,
  check (backup_staff_id is distinct from id)
);

create table bsn.staff_invites (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references bsn.staff(id),
  token_hash text not null unique,
  invited_by uuid references bsn.staff(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz
);

create table bsn.sessions (
  token_hash text primary key,
  staff_id uuid not null references bsn.staff(id),
  mfa_verified boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on bsn.sessions (staff_id);

create table bsn.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);
create table bsn.team_members (
  team_id uuid not null references bsn.teams(id),
  staff_id uuid not null references bsn.staff(id),
  primary key (team_id, staff_id)
);
alter table bsn.settings add foreign key (general_team_id) references bsn.teams(id);

-- 계정 부여·회수 이력 (audit_logs 와 별도로 명시적 보관)
create table bsn.staff_account_events (
  id bigserial primary key,
  staff_id uuid not null references bsn.staff(id),
  actor_id uuid references bsn.staff(id),
  event text not null,  -- invited / activated / role_changed / suspended / left / reactivated / mfa_enrolled / mfa_reset
  detail jsonb,
  at timestamptz not null default now()
);

-- ───────────────────────── 건물 ─────────────────────────
create sequence bsn.building_no_seq;
create table bsn.buildings (
  id text primary key default ('BSN-' || lpad(nextval('bsn.building_no_seq')::text, 3, '0')),
  name text not null check (length(name) between 1 and 80),
  address_display text not null check (length(address_display) <= 200),  -- 공개 가능한 주소
  region_sido text not null,
  region_sigungu text not null,
  region_dong text,
  lat numeric(9,6) check (lat is null or lat between 33 and 39),
  lng numeric(9,6) check (lng is null or lng between 124 and 132),
  floors_above int check (floors_above is null or floors_above between 0 and 200),
  floors_below int check (floors_below is null or floors_below between 0 and 20),
  approval_date date,
  approval_date_kind text not null default '사용승인일',
  register_use text,                 -- 건축물대장상 주용도
  structure text,
  parking_count int check (parking_count is null or parking_count >= 0),
  parking_note text,
  elevator_count int check (elevator_count is null or elevator_count >= 0),
  restroom_note text,
  violation bsn.violation_status not null default 'unconfirmed',
  relationship bsn.relationship_type not null,
  features text[] not null default '{}',
  transport_note text,               -- 직원이 확인한 교통 정보만 입력
  surroundings_note text,
  naver_map_url text check (naver_map_url is null or naver_map_url ~ '^https://(map\.naver\.com|naver\.me)/'),
  kakao_map_url text check (kakao_map_url is null or kakao_map_url ~ '^https://(map\.kakao\.com|kko\.to)/'),
  publish_state bsn.publish_state not null default 'draft',
  intro_allowed boolean not null default false, -- 공실이 없어도 건물 소개를 유지할 권한
  mandate_status bsn.mandate_status not null default 'active',
  mandate_ended_at timestamptz,
  seo_title text check (seo_title is null or length(seo_title) <= 70),
  seo_description text check (seo_description is null or length(seo_description) <= 160),
  is_sample boolean not null default false,
  approved_by uuid references bsn.staff(id),
  approved_at timestamptz,
  created_by uuid references bsn.staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 공개 데이터와 분리된 내부 정보
create table bsn.building_private (
  building_id text primary key references bsn.buildings(id),
  owner_name text,
  owner_phone text,
  owner_email text,
  management_contract_note text,  -- 건물관리 계약 (광고 의뢰와 별도)
  commission_terms text,
  internal_memo text,
  address_full text,              -- 지번·상세 주소 등 내부용
  updated_at timestamptz not null default now()
);

create table bsn.building_assignments (
  building_id text not null references bsn.buildings(id),
  staff_id uuid not null references bsn.staff(id),
  kind bsn.assignment_kind not null,
  assigned_at timestamptz not null default now(),
  primary key (building_id, staff_id)
);
create unique index building_one_primary on bsn.building_assignments (building_id) where kind = 'primary';

-- ───────────────────────── 공간 ─────────────────────────
create sequence bsn.space_no_seq;
create table bsn.spaces (
  id text primary key default ('S-' || lpad(nextval('bsn.space_no_seq')::text, 4, '0')),
  building_id text not null references bsn.buildings(id),
  floor_label text not null check (length(floor_label) <= 20),   -- 예: B1, 1F, 2F
  floor_order int not null,                                        -- 정렬용 (지하는 음수)
  unit_name text check (unit_name is null or length(unit_name) <= 40),
  exclusive_area_m2 numeric(10,2) check (exclusive_area_m2 is null or exclusive_area_m2 > 0),
  contract_area_m2 numeric(10,2) check (contract_area_m2 is null or contract_area_m2 > 0),
  direction text,                -- 주된 출입구 기준 등 (상업용 기준은 법률 확인 필요)
  restroom_note text,
  spec_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived boolean not null default false
);
create index on bsn.spaces (building_id);

-- ───────────────────────── 모집건 ─────────────────────────
create sequence bsn.listing_no_seq;
create table bsn.listings (
  id text primary key default ('L-' || lpad(nextval('bsn.listing_no_seq')::text, 3, '0')),
  building_id text not null references bsn.buildings(id),
  title text check (title is null or length(title) <= 80),       -- 예: 2~3층 통임대
  space_type bsn.space_type not null,                             -- 탐색용 유형 (건축물대장 용도와 별개)
  deal_type text not null default '월세' check (deal_type in ('월세', '전세', '임대(기타)')),
  deposit_status bsn.amount_status not null default 'unentered',
  deposit_krw bigint check (deposit_krw is null or deposit_krw >= 0),
  rent_status bsn.amount_status not null default 'unentered',
  rent_krw bigint check (rent_krw is null or rent_krw >= 0),
  rent_vat bsn.vat_mode not null default 'unconfirmed',
  mgmt_status bsn.amount_status not null default 'unentered',
  mgmt_krw bigint check (mgmt_krw is null or mgmt_krw >= 0),
  mgmt_vat bsn.vat_mode not null default 'unconfirmed',
  mgmt_basis text,          -- 산정 방식 (예: 전용 3.3㎡당 ○원, 정액)
  mgmt_included text,       -- 포함 항목
  mgmt_excluded text,       -- 별도 항목
  price_negotiable boolean not null default false,  -- 가격 표시를 대체하지 않는 보조 표시
  move_in_kind bsn.move_in_kind not null default 'unconfirmed',
  move_in_date date,
  allowed_use_note text,    -- 가능 업종 참고 설명 (인허가 확인 결과 아님)
  permit_check bsn.permit_check not null default 'unchecked',
  permit_check_note text,
  description text check (description is null or length(description) <= 2000),
  publish_state bsn.publish_state not null default 'draft',
  recruit_state bsn.recruit_state not null default 'recruiting',
  accept_inquiries_while_negotiating boolean not null default true,
  hold_reason text,
  last_verified_at timestamptz,
  verified_by uuid references bsn.staff(id),
  next_verify_due timestamptz,
  ad_mandate_confirmed boolean not null default false,
  ad_mandate_ref text,          -- 의뢰 확인 근거 (서면·문자 등 보관 위치)
  ad_mandate_valid_until date,
  approved_by uuid references bsn.staff(id),
  approved_at timestamptz,
  changed_since_approval boolean not null default false,
  contracted_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid references bsn.staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((deposit_status = 'entered') = (deposit_krw is not null)),
  check ((rent_status = 'entered') = (rent_krw is not null)),
  check ((mgmt_status = 'entered') = (mgmt_krw is not null)),
  check ((move_in_kind = 'date') = (move_in_date is not null))
);
create index on bsn.listings (building_id);
create index on bsn.listings (publish_state, recruit_state);

create table bsn.listing_private (
  listing_id text primary key references bsn.listings(id),
  negotiation_floor_note text,   -- 내부 협상 하한선
  commission_note text,
  internal_memo text,
  updated_at timestamptz not null default now()
);

create table bsn.listing_spaces (
  listing_id text not null references bsn.listings(id),
  space_id text not null references bsn.spaces(id),
  primary key (listing_id, space_id)
);
create index on bsn.listing_spaces (space_id);

-- ───────────────────────── 미디어 ─────────────────────────
create table bsn.media (
  id uuid primary key default gen_random_uuid(),
  building_id text not null references bsn.buildings(id),
  space_id text references bsn.spaces(id),
  kind bsn.media_kind not null,
  category bsn.media_category not null default 'other',
  visibility bsn.media_visibility not null default 'internal',
  usage_rights bsn.usage_rights not null default 'unconfirmed',
  privacy_reviewed boolean not null default false, -- 도면·사진의 개인정보/내부자료 노출 검토 여부
  is_representative boolean not null default false,
  is_sample boolean not null default false,
  shot_date date,
  sort_order int not null default 0,
  caption text check (caption is null or length(caption) <= 200),
  original_key text,      -- 원본 (항상 비공개 저장소)
  public_key text,        -- 공개용 변환본 (메타데이터 제거)
  mime text,
  width int,
  height int,
  byte_size bigint,
  video_url text check (video_url is null or video_url ~ '^https://(www\.youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com|www\.instagram\.com)/'),
  uploaded_by uuid references bsn.staff(id),
  created_at timestamptz not null default now(),
  check ((kind = 'video_link') = (video_url is not null))
);
create index on bsn.media (building_id);
create index on bsn.media (space_id);

-- ───────────────────────── 캠페인 / QR ─────────────────────────
create sequence bsn.campaign_no_seq;
create table bsn.campaigns (
  id text primary key default ('C-' || lpad(nextval('bsn.campaign_no_seq')::text, 3, '0')),
  name text not null,
  building_id text references bsn.buildings(id),
  listing_id text references bsn.listings(id),
  utm_source text not null check (utm_source ~ '^[a-z0-9_\-]{1,40}$'),
  utm_medium text not null check (utm_medium ~ '^[a-z0-9_\-]{1,40}$'),
  utm_campaign text not null check (utm_campaign ~ '^[A-Za-z0-9_\-]{1,60}$'),
  utm_content text check (utm_content is null or utm_content ~ '^[A-Za-z0-9_\-]{1,60}$'),
  is_external_ad boolean not null default false,   -- 외부 광고(SNS 등): 모집 종료 시 중지 작업 생성
  active boolean not null default true,
  starts_on date,
  ends_on date,
  budget_krw bigint check (budget_krw is null or budget_krw >= 0),
  spend_krw bigint check (spend_krw is null or spend_krw >= 0),
  note text,
  created_by uuid references bsn.staff(id),
  created_at timestamptz not null default now()
);

create sequence bsn.qr_no_seq;
create table bsn.qr_links (
  code text primary key default ('Q-' || lpad(nextval('bsn.qr_no_seq')::text, 3, '0')),
  building_id text not null references bsn.buildings(id),
  listing_id text references bsn.listings(id),
  placement bsn.qr_placement not null,
  placement_note text,
  campaign_id text references bsn.campaigns(id),
  active boolean not null default true,
  created_by uuid references bsn.staff(id),
  created_at timestamptz not null default now()
);

-- ───────────────────────── 문의 ─────────────────────────
create sequence bsn.inquiry_no_seq;
create table bsn.inquiries (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  idempotency_key uuid not null unique,
  kind bsn.inquiry_kind not null,
  building_id text references bsn.buildings(id),
  listing_id text references bsn.listings(id),
  -- 개인정보 (공개 조회 경로에서 절대 반환하지 않음)
  contact_phone text,
  contact_email text,
  contact_name text,
  contact_phone_hash text,      -- 중복 문의 확인용 HMAC (원문 대조 없이 비교)
  desired_use text,
  desired_area text,
  desired_move_in text,
  message text,
  visit_preference text,        -- 방문 상담 희망 일정 (요청일 뿐 예약 확정 아님)
  consent_required_at timestamptz not null,
  consent_version text not null,
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  first_touch jsonb,
  last_touch jsonb,
  landing_path text,
  qr_code text references bsn.qr_links(code),
  -- 처리
  assigned_to uuid references bsn.staff(id),
  assigned_reason text,
  status bsn.inquiry_status not null default 'new',
  is_valid boolean,
  close_reason text,
  first_response_at timestamptz,
  visit_scheduled_at timestamptz,
  visit_done_at timestamptz,
  final_building_id text references bsn.buildings(id),
  final_listing_id text references bsn.listings(id),
  contract_result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  anonymized_at timestamptz,
  check (contact_phone is not null or contact_email is not null or anonymized_at is not null),
  check (length(coalesce(message, '')) <= 2000),
  check (length(coalesce(contact_name, '')) <= 40),
  check (length(coalesce(contact_phone, '')) <= 20),
  check (length(coalesce(contact_email, '')) <= 254),
  check (length(coalesce(desired_use, '')) <= 100),
  check (length(coalesce(desired_area, '')) <= 50),
  check (length(coalesce(desired_move_in, '')) <= 50),
  check (length(coalesce(visit_preference, '')) <= 200)
);
create index on bsn.inquiries (assigned_to, status);
create index on bsn.inquiries (building_id);
create index on bsn.inquiries (contact_phone_hash);
create index on bsn.inquiries (created_at);

create table bsn.inquiry_events (
  id bigserial primary key,
  inquiry_id uuid not null references bsn.inquiries(id),
  staff_id uuid references bsn.staff(id),
  kind text not null,         -- created / assigned / status / note / call / visit / valid
  from_value text,
  to_value text,
  note text check (note is null or length(note) <= 2000),
  at timestamptz not null default now()
);
create index on bsn.inquiry_events (inquiry_id);

-- 알림 아웃박스: 문의 저장과 같은 트랜잭션에서 생성, 발송은 커밋 후 시도
create table bsn.notifications (
  id bigserial primary key,
  inquiry_id uuid not null references bsn.inquiries(id),
  recipient_staff_id uuid references bsn.staff(id),
  channel text not null default 'webhook',
  status bsn.notify_status not null default 'pending',
  attempts int not null default 0,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on bsn.notifications (status, next_attempt_at);

-- ───────────────────────── 작업 ─────────────────────────
create table bsn.tasks (
  id bigserial primary key,
  kind bsn.task_kind not null,
  title text not null,
  building_id text references bsn.buildings(id),
  listing_id text references bsn.listings(id),
  campaign_id text references bsn.campaigns(id),
  qr_code text references bsn.qr_links(code),
  assigned_to uuid references bsn.staff(id),
  status bsn.task_status not null default 'open',
  note text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references bsn.staff(id)
);
create index on bsn.tasks (status, assigned_to);

-- ───────────────────────── 이용 기록 (개인정보 없음) ─────────────────────────
create table bsn.page_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('page_view', 'click_phone', 'click_kakao', 'qr_scan', 'preview_fetch', 'inquiry_submitted')),
  path text check (length(path) <= 300),
  building_id text,
  listing_id text,
  qr_code text,
  visitor_id text check (visitor_id is null or visitor_id ~ '^[a-f0-9\-]{8,40}$'),
  utm_source text, utm_medium text, utm_campaign text, utm_content text,
  referrer_host text,
  is_bot boolean not null default false,
  is_staff boolean not null default false
);
create index on bsn.page_events (at);
create index on bsn.page_events (building_id, at);

-- ───────────────────────── 건물주 보고 메모 ─────────────────────────
create table bsn.owner_report_notes (
  building_id text not null references bsn.buildings(id),
  period_from date not null,
  period_to date not null,
  promotion_activities text,
  repeated_questions text,
  next_actions text,
  updated_by uuid references bsn.staff(id),
  updated_at timestamptz not null default now(),
  primary key (building_id, period_from, period_to)
);

-- ───────────────────────── 요청 빈도 제한 ─────────────────────────
create table bsn.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);

-- ───────────────────────── 변경 이력 ─────────────────────────
create table bsn.audit_logs (
  id bigserial primary key,
  at timestamptz not null default now(),
  staff_id uuid,
  entity text not null,
  entity_id text not null,
  action text not null,     -- insert / update / delete
  changes jsonb not null    -- { 필드: [이전값, 이후값] }
);
create index on bsn.audit_logs (entity, entity_id);
create index on bsn.audit_logs (at);
