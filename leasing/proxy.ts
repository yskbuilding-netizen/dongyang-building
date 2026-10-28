import { NextResponse, type NextRequest } from 'next/server';

// 검수·개발 환경 전체를 검색 제외 (접근 통제를 대신하지 않음)
export function proxy(_req: NextRequest) {
  const res = NextResponse.next();
  if (process.env.APP_ENV !== 'production') res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|admin/upload).*)'] };
