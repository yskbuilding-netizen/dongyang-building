import type { Metadata } from 'next';
import { requireStaff } from '@/lib/auth';
import { env } from '@/lib/env';
import { logout } from '@/lib/actions/auth';

export const metadata: Metadata = { title: { default: '관리자', template: '%s | BSN 임대 관리자' }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireStaff();
  const links: [string, string, boolean?][] = [
    ['/admin', '대시보드'], ['/admin/inquiries', '문의'], ['/admin/buildings', '건물·모집'], ['/admin/tasks', '작업'],
    ['/admin/qr', 'QR'], ['/admin/campaigns', '캠페인'], ['/admin/stats', '성과 집계'], ['/admin/me', '내 정보'],
    ['/admin/staff', '직원·권한', true], ['/admin/settings', '운영 설정', true], ['/admin/notifications', '알림 발송', true],
    ['/admin/audit', '변경 이력', true], ['/admin/export', '데이터 내보내기', true],
  ];
  return (
    <div className="admin-shell">
      <aside className="admin-nav">
        <div style={{ fontWeight: 800, color: '#fff', padding: '4px 10px 10px' }}>BSN 임대 관리자</div>
        {!env.isProduction && <div className="tiny" style={{ color: '#f0d58a', padding: '0 10px 8px' }}>{env.appEnv === 'staging' ? '검수 환경' : '개발 환경'}</div>}
        <nav aria-label="관리자 메뉴">
          {links.filter(([, , admin]) => !admin || s.isAdmin).map(([href, label]) => <a key={href} href={href}>{label}</a>)}
          <a href="/lease" target="_blank">공개 사이트 ↗</a>
        </nav>
        <div className="who">
          {s.name} · {s.isAdmin ? '운영 관리자' : '담당 직원'}
          <form action={logout}><button className="btn ghost small" style={{ color: '#ddd', borderColor: '#444', marginTop: 6 }}>로그아웃</button></form>
        </div>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
