import type { Metadata } from 'next';
import { connection } from 'next/server';
import { loadPublicSettings } from '@/lib/public-data';
import { retentionText } from '@/lib/form-token';

export const metadata: Metadata = { title: '개인정보 처리 안내', alternates: { canonical: '/privacy' } };

// 이 안내문의 확정 문구는 BSN 이 법률 검토 후 확정해야 한다. 미확정 항목은 [BSN 확정 필요]로 표시한다.
export default async function PrivacyPage() {
  await connection();
  const s = await loadPublicSettings();
  const pending = <span className="badge warn">BSN 확정 필요</span>;
  return (
    <main className="wrap" style={{ paddingTop: 20, maxWidth: 800 }}>
      <h1>개인정보 처리 안내</h1>
      {!s.privacy_policy_confirmed && (
        <p className="notice warn">이 안내는 검수용 초안입니다. 보유기간, 처리 위탁, 국외 이전 항목은 BSN 확정 후 게시해야 합니다.</p>
      )}
      <p className="small muted">동의 문구 버전: {s.privacy_consent_version}</p>

      <h2>1. 처리 주체</h2>
      <p>{s.brokerage_name ?? '[중개사무소 명칭]'} {s.privacy_controller_note ?? ''} {!s.privacy_controller_note && pending}</p>

      <h2>2. 수집·이용 목적과 항목</h2>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>구분</th><th>목적</th><th>항목</th><th>근거</th></tr></thead>
        <tbody>
          <tr><td>필수</td><td>임대 상담·문의 처리, 현장 안내 일정 조율</td><td>전화번호 또는 이메일 중 1개</td><td>정보주체 동의</td></tr>
          <tr><td>선택 입력</td><td>상담 정확도 향상</td><td>이름·호칭, 희망 업종·면적·입주 시점, 문의 내용, 방문 희망 일정</td><td>정보주체 동의</td></tr>
          <tr><td>선택 동의</td><td>다른 매물·서비스 안내(마케팅)</td><td>위와 동일 (동의한 경우에만)</td><td>별도 선택 동의</td></tr>
          <tr><td>자동 기록</td><td>광고·홍보 성과 측정</td><td>유입 경로 구분값(utm, QR 코드), 방문 페이지, 무작위 방문자 식별값(브라우저 저장)</td><td>{pending}</td></tr>
        </tbody>
      </table></div>
      <p className="small">이름·연락처·문의 내용은 주소창(URL)이나 분석 도구로 전송하지 않습니다.</p>

      <h2>3. 보유·이용 기간</h2>
      <p>{retentionText(s.inquiry_retention_days)}</p>

      <h2>4. 동의 거부 권리</h2>
      <p>개인정보 수집·이용에 동의하지 않을 수 있습니다. 필수 항목에 동의하지 않으면 온라인 문의 접수가 불가하며, 전화 상담은 이용할 수 있습니다. 마케팅 수신 동의는 선택이며 거부해도 상담에 영향이 없습니다.</p>

      <h2>5. 처리 위탁 및 국외 이전</h2>
      <p>{s.privacy_processors_note ?? <>호스팅·데이터베이스·파일 저장·알림·분석 서비스의 실제 제공자, 저장 국가, 이전 근거를 확인해 기재해야 합니다. {pending}</>}</p>

      <h2>6. 문의처</h2>
      <p>{s.brokerage_name ?? '[중개사무소 명칭]'} · {s.brokerage_phone ?? '[대표전화]'} · {s.brokerage_address ?? '[소재지]'}</p>
    </main>
  );
}
