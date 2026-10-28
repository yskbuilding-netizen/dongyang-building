import 'server-only';
import { one, type Db } from './db';

// 지표 정의 (집계 화면과 보고서가 같은 정의를 사용)
//  page_views      : 페이지 접근 행동 수 (JS 실행 브라우저 기준, 봇·직원 제외). 사람 수가 아님.
//  unique_daily    : 같은 브라우저(무작위 ID)·같은 경로·같은 날 중복을 제거한 방문 수. 기기 변경·저장소 삭제 시 별도로 집계됨.
//  phone_clicks / kakao_clicks : 버튼을 누른 행동. 통화 연결·상담 완료가 아님.
//  qr_scans        : /q/ 고정 주소 요청 (봇 제외)
//  previews        : 메신저·SNS 공유 미리보기 요청 (방문에 포함하지 않음)
//  inquiries       : 서버에 저장 완료된 문의
//  valid           : 직원이 실제 수요를 확인한 문의
//  visit_scheduled / visit_done / negotiating / contracted : 직원 기록 기준
export type Metrics = {
  page_views: number; unique_daily: number; phone_clicks: number; kakao_clicks: number; qr_scans: number; previews: number; bots: number; staff_views: number;
  inquiries: number; valid: number; invalid: number; visit_scheduled: number; visit_done: number; negotiating: number; contracted: number; spend: number | null;
};

export async function metrics(c: Db, from: string, to: string, buildingId: string | null): Promise<Metrics> {
  const p = [from, to, buildingId];
  const ev = (await one<any>(c, `select
      count(*) filter (where kind = 'page_view' and not is_bot and not is_staff)::int as page_views,
      count(distinct (visitor_id, path, (at at time zone 'Asia/Seoul')::date)) filter (where kind = 'page_view' and not is_bot and not is_staff and visitor_id is not null)::int as unique_daily,
      count(*) filter (where kind = 'click_phone' and not is_bot and not is_staff)::int as phone_clicks,
      count(*) filter (where kind = 'click_kakao' and not is_bot and not is_staff)::int as kakao_clicks,
      count(*) filter (where kind = 'qr_scan' and not is_bot and not is_staff)::int as qr_scans,
      count(*) filter (where kind = 'preview_fetch')::int as previews,
      count(*) filter (where is_bot and kind <> 'preview_fetch')::int as bots,
      count(*) filter (where is_staff)::int as staff_views
    from bsn.page_events where at >= $1::date and at < $2::date + 1 and ($3::text is null or building_id = $3)`, p))!;
  const iq = (await one<any>(c, `select count(*)::int as inquiries,
      count(*) filter (where is_valid)::int as valid, count(*) filter (where is_valid = false)::int as invalid,
      count(*) filter (where visit_scheduled_at is not null or status in ('visit_scheduled','visit_done','negotiating','contracted'))::int as visit_scheduled,
      count(*) filter (where visit_done_at is not null or status in ('visit_done','negotiating','contracted'))::int as visit_done,
      count(*) filter (where status in ('negotiating','contracted'))::int as negotiating,
      count(*) filter (where status = 'contracted')::int as contracted
    from bsn.inquiries where created_at >= $1::date and created_at < $2::date + 1 and ($3::text is null or building_id = $3 or final_building_id = $3)`, p))!;
  const sp = (await one<{ spend: number | null }>(c, `select sum(spend_krw)::bigint as spend from bsn.campaigns
    where spend_krw is not null and ($3::text is null or building_id = $3)
      and coalesce(starts_on, '-infinity'::date) <= $2::date and coalesce(ends_on, 'infinity'::date) >= $1::date`, p))!;
  return { ...ev, ...iq, spend: sp.spend };
}

export function defaultPeriod(sp: { from?: string; to?: string }) {
  const iso = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : iso(new Date());
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : iso(new Date(Date.now() - 27 * 86400_000));
  return { from, to };
}
