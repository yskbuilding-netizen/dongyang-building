import { NextResponse, type NextRequest } from 'next/server';
import { one, withAnon } from '@/lib/db';
import { storage } from '@/lib/storage';
import { readSession, staffDb } from '@/lib/auth';
import { verifyExpiring } from '@/lib/crypto';

// 공개 미디어: pub_media 뷰(공개·사용권한 확인·도면 개인정보 검토 완료)에 있는 파일만 전달.
// 내부 자료: 로그인 직원(?internal=1) 또는 직원이 발급한 만료 서명 링크(?k=…&t=…)로만 원본 접근.
export async function GET(req: NextRequest, ctx: RouteContext<'/media/[id]'>) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Not found', { status: 404 });
  const internal = req.nextUrl.searchParams.get('internal') === '1';
  const token = req.nextUrl.searchParams.get('t');

  // 만료 서명 링크: 직원이 발급한 기간 한정 링크 (예: 건물주에게 내부 도면 전달). 서명에 저장소 키가 포함되어 위조 불가.
  const signedKey = req.nextUrl.searchParams.get('k');
  if (token && signedKey) {
    if (!verifyExpiring(`media:${id}:${signedKey}`, token)) return new NextResponse('링크가 만료되었거나 올바르지 않습니다.', { status: 403 });
    return serve(signedKey, 'private, no-store');
  }

  if (internal) {
    const s = await readSession();
    if (!s) return new NextResponse('Unauthorized', { status: 401 });
    const m = await staffDb(s, (c) => one<{ original_key: string | null; public_key: string | null }>(c,
      'select original_key, public_key from bsn.media where id = $1', [id]));
    const key = req.nextUrl.searchParams.get('v') === 'public' ? m?.public_key : m?.original_key ?? m?.public_key;
    if (!key) return new NextResponse('Not found', { status: 404 });
    return serve(key, 'private, no-store');
  }

  const m = await withAnon((c) => one<{ public_key: string; mime: string }>(c,
    'select public_key, mime from bsn.pub_media where id = $1 and public_key is not null', [id]));
  if (!m) return new NextResponse('Not found', { status: 404 });
  // 공개 해제 시 1분 이내 반영되도록 짧은 캐시
  return serve(m.public_key, 'public, max-age=60');
}

async function serve(key: string, cache: string) {
  const f = await storage().get(key);
  if (!f) return new NextResponse('Not found', { status: 404 });
  const headers: Record<string, string> = { 'Content-Type': f.contentType, 'Cache-Control': cache, 'Content-Disposition': 'inline' };
  if (cache.startsWith('private')) headers['X-Robots-Tag'] = 'noindex';
  return new NextResponse(new Uint8Array(f.body), { headers });
}
