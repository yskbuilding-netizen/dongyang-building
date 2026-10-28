import 'server-only';
import { many, withAnon } from './db';
import type { PubBuilding, PubListing } from './public-data';

export type SearchFilters = {
  region?: string;         // 시군구 (예: '강남구')
  type?: string;           // 탐색용 공간 유형
  areaMin?: number;        // ㎡, 모집건 전용면적 합계 기준
  areaMax?: number;
  depositMax?: number;     // 원
  rentMax?: number;        // 원
  moveBy?: string;         // 'now' 또는 YYYY-MM-DD
};

const num = (v: string | string[] | undefined, mult = 1) => {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return undefined;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n * mult : undefined;
};
const str = (v: string | string[] | undefined) => {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s.slice(0, 40) : undefined;
};

/** 검색 화면 입력 단위: 면적 ㎡, 보증금·월세 만원 */
export function parseFilters(sp: Record<string, string | string[] | undefined>): SearchFilters {
  const moveBy = str(sp.move);
  return {
    region: str(sp.region), type: str(sp.type),
    areaMin: num(sp.amin), areaMax: num(sp.amax),
    depositMax: num(sp.dmax, 10_000), rentMax: num(sp.rmax, 10_000),
    moveBy: moveBy === 'now' || /^\d{4}-\d{2}-\d{2}$/.test(moveBy ?? '') ? moveBy : undefined,
  };
}

export type SearchResult = {
  groups: { building: PubBuilding; matches: PubListing[]; liveListingCount: number; cover: string | null }[];
  counts: { buildings: number; listings: number; spaces: number };
  regions: string[];
};

/**
 * 모든 조건은 같은 모집건 행(pub_listings 한 행)에 함께 적용된다.
 * 한 건물의 2층 월세와 5층 면적을 섞어 조건에 맞는 것처럼 보이지 않도록, 건물 단위 집계로 필터하지 않는다.
 */
export async function searchListings(f: SearchFilters): Promise<SearchResult> {
  const where: string[] = [];
  const p: unknown[] = [];
  const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace('?', `$${p.length}`)); };
  if (f.region) add('b.region_sigungu = ?', f.region);
  if (f.type) add('l.space_type::text = ?', f.type);
  if (f.areaMin !== undefined) add('l.exclusive_area_m2 >= ?', f.areaMin);
  if (f.areaMax !== undefined) add('l.exclusive_area_m2 <= ?', f.areaMax);
  if (f.depositMax !== undefined) add("(l.deposit_status = 'entered' and l.deposit_krw <= ?)", f.depositMax);
  if (f.rentMax !== undefined) add("(l.rent_status = 'entered' and l.rent_krw <= ?)", f.rentMax);
  if (f.moveBy === 'now') where.push("l.move_in_kind = 'immediate'");
  else if (f.moveBy) add("(l.move_in_kind = 'immediate' or (l.move_in_kind = 'date' and l.move_in_date <= ?::date))", f.moveBy);

  return withAnon(async (c) => {
    const rows = await many<PubListing>(c,
      `select l.* from bsn.pub_listings l join bsn.pub_buildings b on b.id = l.building_id
       ${where.length ? 'where ' + where.join(' and ') : ''}
       order by b.updated_at desc, b.id, l.floor_min, l.id`, p);
    const ids = [...new Set(rows.map((r) => r.building_id))];
    const buildings = ids.length
      ? await many<PubBuilding>(c, 'select * from bsn.pub_buildings where id = any($1)', [ids]) : [];
    const covers = ids.length
      ? await many<{ building_id: string; id: string }>(c,
          `select distinct on (building_id) building_id, id from bsn.pub_media
           where building_id = any($1) and kind = 'photo' and space_id is null
           order by building_id, is_representative desc, sort_order, id`, [ids]) : [];
    const spaceCount = rows.length
      ? (await many<{ n: number }>(c, 'select count(distinct space_id)::int as n from bsn.pub_listing_spaces where listing_id = any($1)',
          [rows.map((r) => r.id)]))[0].n : 0;
    const regions = (await many<{ r: string }>(c,
      'select distinct region_sigungu as r from bsn.pub_buildings where live_listing_count > 0 order by 1')).map((x) => x.r);
    const byId = new Map(buildings.map((b) => [b.id, b]));
    const coverBy = new Map(covers.map((m) => [m.building_id, m.id]));
    return {
      groups: ids.map((id) => ({
        building: byId.get(id)!, matches: rows.filter((r) => r.building_id === id),
        liveListingCount: byId.get(id)!.live_listing_count, cover: coverBy.get(id) ?? null,
      })),
      counts: { buildings: ids.length, listings: rows.length, spaces: spaceCount },
      regions,
    };
  });
}
