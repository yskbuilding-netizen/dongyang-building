import type { Metadata } from 'next';
import { one, withAnon } from '@/lib/db';
import { sha256 } from '@/lib/crypto';
import { acceptInvite } from '@/lib/actions/auth';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';

export const metadata: Metadata = { title: '직원 계정 활성화', robots: { index: false, follow: false } };

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ err?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const info = await withAnon((c) => one<{ email: string; name: string; role: string }>(c, 'select * from bsn.auth_invite_info($1)', [sha256(token)]));
  return (
    <main className="wrap" style={{ maxWidth: 460, paddingTop: 40 }}>
      <h1>직원 계정 활성화</h1>
      <Flash sp={sp} />
      {!info ? <p className="notice bad">초대 링크가 만료되었거나 이미 사용되었습니다. 운영 관리자에게 재발급을 요청하세요.</p> : (
        <form action={acceptInvite} className="stack card card-body">
          <input type="hidden" name="token" value={token} />
          <p>{info.name} ({info.email}) · {info.role === 'admin' ? '운영 관리자' : '담당 직원'}</p>
          <div><label className="f" htmlFor="pw">비밀번호 (12자 이상)</label><input id="pw" name="password" type="password" minLength={12} autoComplete="new-password" required /></div>
          <div><label className="f" htmlFor="pw2">비밀번호 확인</label><input id="pw2" name="password2" type="password" minLength={12} autoComplete="new-password" required /></div>
          <Submit>계정 활성화</Submit>
        </form>
      )}
    </main>
  );
}
