import type { MetadataRoute } from 'next';
import { env } from '@/lib/env';
import { many, withAnon } from '@/lib/db';

export const dynamic = 'force-dynamic';

// sitemap 의 URL 은 canonical 과 동일하게 추적 매개변수 없는 건물 주소만 사용
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!env.isProduction) return [];
  const rows = await withAnon((c) => many<{ id: string; updated_at: string }>(c,
    'select id, updated_at from bsn.pub_buildings where not is_sample order by id'));
  return [
    { url: `${env.baseUrl}/lease`, changeFrequency: 'daily' },
    ...rows.map((r) => ({ url: `${env.baseUrl}/buildings/${r.id}`, lastModified: new Date(r.updated_at), changeFrequency: 'weekly' as const })),
  ];
}
