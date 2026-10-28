import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { env } from '@/lib/env';
import { QR_PLACEMENT } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';

export const metadata = { title: 'QR' };

export default async function QrList({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const rows = await staffDb(s, (c) => many<any>(c, `select q.*, b.name, (select count(*)::int from bsn.page_events e where e.qr_code = q.code and e.kind = 'qr_scan' and not e.is_bot) as scans,
    (select count(*)::int from bsn.inquiries i where i.qr_code = q.code) as inquiries, vs.is_live
    from bsn.qr_links q join bsn.buildings b on b.id = q.building_id left join bsn.v_listing_state vs on vs.id = q.listing_id order by q.code desc`));
  return (
    <>
      <h1>QR 코드</h1>
      <Flash sp={sp} />
      <p className="small muted">새 QR 은 건물 화면의 “QR 코드”에서 발급합니다. 인쇄 전 실제 출력 크기(권장 한 변 3cm 이상, 현수막은 거리 ÷ 10 이상)로 시험 인쇄해 휴대전화 카메라로 연결을 확인하세요.</p>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>코드</th><th>건물</th><th>대상</th><th>배포 위치</th><th>스캔(봇 제외)</th><th>문의</th><th>다운로드</th></tr></thead>
        <tbody>{rows.map((q) => (
          <tr key={q.code}>
            <td>{q.code}{!q.active && <span className="badge">배포 중단</span>}</td>
            <td><a href={`/admin/buildings/${q.building_id}#qr`}>{q.building_id}</a> {q.name}</td>
            <td>{q.listing_id ? <>{q.listing_id} {q.is_live ? <span className="badge ok">모집 중</span> : <span className="badge bad">모집 종료 → 종료 안내</span>}</> : '건물'}</td>
            <td>{QR_PLACEMENT[q.placement]}{q.placement_note ? ` · ${q.placement_note}` : ''}</td>
            <td className="num">{q.scans}</td><td className="num">{q.inquiries}</td>
            <td className="row"><a className="btn ghost small" href={`/admin/qr-download/${q.code}?format=svg`}>SVG</a><a className="btn ghost small" href={`/admin/qr-download/${q.code}?format=png`}>PNG</a></td>
          </tr>))}</tbody>
      </table></div>
      <p className="tiny muted">연결 주소: {env.baseUrl}/q/코드 → 등록된 건물 페이지로만 이동 (외부 주소 불가)</p>
    </>
  );
}
