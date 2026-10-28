import { env } from '@/lib/env';
import { loadPublicSettings } from '@/lib/public-data';
import { Brand } from '@/components/Brand';
import { Attribution } from '@/components/Attribution';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const s = await loadPublicSettings();
  const brokerageMissing = !s.brokerage_name || !s.brokerage_reg_no || !s.brokerage_phone;
  return (
    <>
      {!env.isProduction && (
        <div className="env-banner" role="note">
          {env.appEnv === 'staging' ? '검수 환경' : '개발 환경'} — 실제 서비스가 아닙니다. 검색엔진 수집 제외.
        </div>
      )}
      <header className="site-header">
        <div className="wrap">
          <Brand name={s.service_name} />
          <nav className="nav" aria-label="주요 메뉴">
            <a href="/lease">전체 임대 공간</a>
            <a href="/inquiry">조건 상담</a>
          </nav>
        </div>
      </header>
      <Attribution />
      {children}
      <footer className="site-footer">
        <div className="wrap">
          <strong>{s.brokerage_name ?? '[중개사무소 명칭 미입력]'}</strong>
          <dl>
            <dt>대표</dt><dd>{s.brokerage_representative ?? '[미입력]'}</dd>
            <dt>등록번호</dt><dd>{s.brokerage_reg_no ?? '[미입력]'}</dd>
            <dt>소재지</dt><dd>{s.brokerage_address ?? '[미입력]'}</dd>
            <dt>대표전화</dt><dd>{s.brokerage_phone ?? '[미입력]'}</dd>
          </dl>
          {brokerageMissing && (
            <p className="tiny">※ 중개사무소 표시 정보가 입력되지 않았습니다. 실제 공개 전 관리자 &gt; 운영 설정에서 등록 정보를 입력해야 합니다.</p>
          )}
          <p className="tiny">
            게시된 조건은 각 공간에 표시된 최종 확인일 기준이며, 계약 전 담당자 확인이 필요합니다. 본 사이트는 임대 계약 성사를 보장하지 않습니다.
          </p>
          <p className="tiny"><a href="/privacy">개인정보 처리 안내</a></p>
        </div>
      </footer>
    </>
  );
}
