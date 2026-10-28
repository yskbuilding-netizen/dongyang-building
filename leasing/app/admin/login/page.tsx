import type { Metadata } from 'next';
import { login } from '@/lib/actions/auth';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';

export const metadata: Metadata = { title: '직원 로그인', robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="wrap" style={{ maxWidth: 420, paddingTop: 48 }}>
      <h1>BSN 임대 관리자</h1>
      <p className="muted small">직원 전용입니다. 계정은 운영 관리자의 초대로만 발급됩니다.</p>
      <Flash sp={sp} />
      <form action={login} className="stack card card-body">
        <div><label className="f" htmlFor="email">이메일</label><input id="email" name="email" type="email" autoComplete="username" required /></div>
        <div><label className="f" htmlFor="pw">비밀번호</label><input id="pw" name="password" type="password" autoComplete="current-password" required /></div>
        <Submit>로그인</Submit>
      </form>
    </main>
  );
}
