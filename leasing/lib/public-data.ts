import 'server-only';
import { many, one, withAnon, type Db } from './db';
import type { AmountStatus, VatMode } from './format';

// 공개 화면은 bsn_anon 역할로 pub_* 뷰만 조회한다 (내부 메모·소유주 연락처·고객 정보 접근 불가).
export type PubSettings = {
  service_name: string; brokerage_name: string | null; brokerage_address: string | null; brokerage_phone: string | null;
  brokerage_reg_no: string | null; brokerage_representative: string | null; kakao_channel_url: string | null;
  business_hours_note: string | null; privacy_policy_confirmed: boolean; privacy_consent_version: string;
  inquiry_retention_days: number | null; privacy_controller_note: string | null; privacy_processors_note: string | null;
};

export type PubBuilding = {
  id: string; name: string; address_display: string; region_sido: string; region_sigungu: string; region_dong: string | null;
  lat: number | null; lng: number | null; floors_above: number | null; floors_below: number | null;
  approval_date: string | null; approval_date_kind: string; register_use: string | null; structure: string | null;
  parking_count: number | null; parking_note: string | null; elevator_count: number | null; restroom_note: string | null;
  violation: string; relationship: string; features: string[]; transport_note: string | null; surroundings_note: string | null;
  naver_map_url: string | null; kakao_map_url: string | null; intro_allowed: boolean; seo_title: string | null;
  seo_description: string | null; is_sample: boolean; updated_at: string; live_listing_count: number; live_space_count: number;
  last_verified_at: string | null; public_agent: { name: string; phone: string | null } | null;
};

export type PubListing = {
  id: string; building_id: string; title: string | null; space_type: string; deal_type: string;
  deposit_status: AmountStatus; deposit_krw: number | null; rent_status: AmountStatus; rent_krw: number | null; rent_vat: VatMode;
  mgmt_status: AmountStatus; mgmt_krw: number | null; mgmt_vat: VatMode; mgmt_basis: string | null; mgmt_included: string | null;
  mgmt_excluded: string | null; price_negotiable: boolean; move_in_kind: string; move_in_date: string | null;
  allowed_use_note: string | null; permit_check: string; permit_check_note: string | null; description: string | null;
  recruit_state: 'recruiting' | 'negotiating'; accept_inquiries_while_negotiating: boolean; last_verified_at: string;
  ad_mandate_valid_until: string | null; exclusive_area_m2: number | null; contract_area_m2: number | null;
  space_count: number; floor_min: number; floor_labels: string;
};

export type PubSpace = {
  id: string; building_id: string; floor_label: string; floor_order: number; unit_name: string | null;
  exclusive_area_m2: number | null; contract_area_m2: number | null; direction: string | null; restroom_note: string | null; spec_note: string | null;
};

export type PubMedia = {
  id: string; building_id: string; space_id: string | null; kind: 'photo' | 'floorplan' | 'video_link' | 'document';
  category: string; caption: string | null; shot_date: string | null; sort_order: number; width: number | null; height: number | null;
  mime: string | null; video_url: string | null; is_representative: boolean; is_sample: boolean;
};

export function getSettings(c: Db) {
  return one<PubSettings>(c, 'select * from bsn.pub_settings');
}

export async function loadPublicSettings(): Promise<PubSettings> {
  return (await withAnon(getSettings))!;
}

export type BuildingPage =
  | { kind: 'page'; building: PubBuilding; listings: PubListing[]; spaces: PubSpace[]; links: { listing_id: string; space_id: string }[];
      media: PubMedia[]; settings: PubSettings; requestedListing: { id: string; is_live: boolean; floor_labels: string | null } | null }
  | { kind: 'ended'; mandateEnded: boolean; settings: PubSettings; requestedListing: { id: string; is_live: boolean; floor_labels: string | null } | null }
  | { kind: 'missing' };

export async function loadBuildingPage(id: string, listingId: string | null): Promise<BuildingPage> {
  return withAnon(async (c) => {
    const settings = (await getSettings(c))!;
    const requestedListing = listingId
      ? await one<{ id: string; is_live: boolean; floor_labels: string | null }>(c,
          'select id, is_live, floor_labels from bsn.pub_listing_stub where id = $1 and building_id = $2', [listingId, id])
      : null;
    const building = await one<PubBuilding>(c, 'select * from bsn.pub_buildings where id = $1', [id]);
    if (!building) {
      const stub = await one<{ mandate_ended: boolean }>(c, 'select mandate_ended from bsn.pub_building_stub where id = $1', [id]);
      if (!stub) return { kind: 'missing' };
      return { kind: 'ended', mandateEnded: stub.mandate_ended, settings, requestedListing };
    }
    const listings = await many<PubListing>(c,
      'select * from bsn.pub_listings where building_id = $1 order by floor_min, id', [id]);
    const spaces = await many<PubSpace>(c, 'select * from bsn.pub_spaces where building_id = $1 order by floor_order, unit_name', [id]);
    const links = await many<{ listing_id: string; space_id: string }>(c,
      'select pls.* from bsn.pub_listing_spaces pls join bsn.pub_listings pl on pl.id = pls.listing_id where pl.building_id = $1', [id]);
    const media = await many<PubMedia>(c,
      'select id, building_id, space_id, kind, category, caption, shot_date, sort_order, width, height, mime, video_url, is_representative, is_sample from bsn.pub_media where building_id = $1 order by is_representative desc, sort_order, id', [id]);
    return { kind: 'page', building, listings, spaces, links, media, settings, requestedListing };
  });
}

export async function representativePhoto(c: Db, buildingId: string) {
  return one<{ id: string }>(c,
    "select id from bsn.pub_media where building_id = $1 and kind = 'photo' and space_id is null order by is_representative desc, sort_order limit 1",
    [buildingId]);
}
