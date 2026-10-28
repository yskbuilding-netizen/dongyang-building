import type { Metrics } from '@/lib/metrics';
import { krw, ratio } from '@/lib/format';

export function MetricsTable({ m, showCost = true }: { m: Metrics; showCost?: boolean }) {
  const rows: [string, string | number, string][] = [
    ['페이지 방문 (행동 수)', m.page_views, '페이지 접근 횟수. 방문자·임차인 수가 아님. 광고 차단·JS 미실행 시 누락'],
    ['중복 제거 방문', m.unique_daily, '같은 브라우저·경로·날짜 중복 제거. 기기 변경 시 별도 집계'],
    ['QR 스캔', m.qr_scans, '고정 QR 주소 요청 (봇 제외)'],
    ['전화 버튼 클릭', m.phone_clicks, '버튼을 누른 행동. 실제 통화 연결이 아님'],
    ['카카오 버튼 클릭', m.kakao_clicks, '상담 완료가 아님'],
    ['문의 접수', m.inquiries, '서버 저장 완료 건'],
    ['유효 문의', m.valid, '직원이 실제 수요를 확인한 건'],
    ['방문 예정', m.visit_scheduled, '담당자가 일정 확정·기록한 건'],
    ['방문 완료', m.visit_done, '담당자 기록'],
    ['협의 진행', m.negotiating, ''],
    ['계약', m.contracted, '담당자가 확인한 계약 결과'],
    ['유효 문의율', ratio(m.valid, m.inquiries), '유효 문의 ÷ 문의 접수'],
    ['문의 전환율', ratio(m.inquiries, m.unique_daily), '문의 ÷ 중복 제거 방문 (참고값)'],
  ];
  if (showCost) {
    rows.push(['집행 광고비', m.spend === null ? '입력 없음' : krw(m.spend), '캠페인에 입력된 금액 합계 (기간 겹침 기준)']);
    rows.push(['유효 문의당 비용', m.spend === null ? '해당 없음' : ratio(m.spend, m.valid, 'krw'), '광고비 ÷ 유효 문의']);
  }
  return (
    <div className="scroll-x"><table className="t">
      <thead><tr><th>지표</th><th>값</th><th>정의·한계</th></tr></thead>
      <tbody>{rows.map(([k, v, d]) => <tr key={k}><td>{k}</td><td className="num"><b>{v}</b></td><td className="tiny muted">{d}</td></tr>)}</tbody>
    </table>
    <p className="tiny muted">제외: 봇 {m.bots}건, 공유 미리보기 {m.previews}건, 직원 점검 {m.staff_views}건. 측정은 광고 차단·기기 변경 등으로 완전하지 않을 수 있습니다. 기존 전화 문의가 웹으로 옮겨온 효과와 신규 수요는 이 숫자만으로 구분되지 않으므로, 유입 경로와 상담 기록을 함께 확인하세요.</p>
    </div>
  );
}
