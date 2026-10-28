import type { Metadata, Viewport } from 'next';
import './globals.css';
import { env } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(env.baseUrl),
    title: { default: 'BSN 임대', template: '%s | BSN 임대' },
    description: 'BSN 이 관리·중개하는 건물의 임대 공간 안내',
    // 검수·개발 환경은 검색 제외 (접근 통제를 대신하지 않음)
    robots: env.isProduction ? undefined : { index: false, follow: false },
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#ffffff' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
