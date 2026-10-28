import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { readSession } from '@/lib/auth';
import { one, withAnon } from '@/lib/db';
import { decrypt, encrypt, newTotpSecret } from '@/lib/crypto';
import { logout, verifyMfa } from '@/lib/actions/auth';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';

export const metadata: Metadata = { title: '다중 인증', robots: { index: false, follow: false } };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const s = await readSession();
  if (!s) redirect('/admin/login');
  if (s.mfaVerified) redirect('/admin');

  let enroll: { secret: string; svg: string } | null = null;
  if (!s.mfaEnabled) {
    // 등록 전: 비밀값이 없으면 새로 만들어 암호화 저장 (등록 완료 후에는 변경 불가, 관리자 초기화 필요)
    const enc = await withAnon((c) => one<{ s: string | null }>(c, 'select bsn.auth_mfa_secret($1) as s', [s.tokenHash]));
    let secret = enc?.s ? decrypt(enc.s) : null;
    if (!secret) {
      secret = newTotpSecret();
      await withAnon((c) => c.query('select bsn.auth_set_mfa_secret($1, $2)', [s.tokenHash, encrypt(secret!)]));
    }
    const uri = `otpauth://totp/${encodeURIComponent(`BSN 임대:${s.email}`)}?secret=${secret}&issuer=${encodeURIComponent('BSN 임대')}&period=30&digits=6`;
    enroll = { secret, svg: await QRCode.toString(uri, { type: 'svg', margin: 2, width: 200 }) };
  }
  return (
    <main className="wrap" style={{ maxWidth: 480, paddingTop: 40 }}>
      <h1>다중 인증</h1>
      <Flash sp={sp} />
      {enroll ? (
        <div className="stack">
          <p>{s.role === 'admin' ? '운영 관리자 계정은 다중 인증이 필수입니다.' : '다중 인증을 등록합니다.'} 인증 앱(Google Authenticator, Microsoft Authenticator 등)으로 아래 QR 을 스캔하세요.</p>
          <div style={{ width: 200 }} dangerouslySetInnerHTML={{ __html: enroll.svg }} />
          <p className="small">직접 입력용 키: <code style={{ wordBreak: 'break-all' }}>{enroll.secret}</code></p>
        </div>
      ) : <p>인증 앱에 표시된 6자리 코드를 입력하세요.</p>}
      <form action={verifyMfa} className="stack card card-body" style={{ marginTop: 16 }}>
        <div><label className="f" htmlFor="code">6자리 코드</label>
          <input id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /></div>
        <Submit>확인</Submit>
      </form>
      {enroll && s.role !== 'admin' && <p className="small" style={{ marginTop: 12 }}><a href="/admin">나중에 등록하기</a> (담당 직원은 선택 사항)</p>}
      <form action={logout} style={{ marginTop: 12 }}><button className="btn ghost small" type="submit">로그아웃</button></form>
    </main>
  );
}
