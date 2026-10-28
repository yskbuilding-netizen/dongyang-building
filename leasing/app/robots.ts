import type { MetadataRoute } from 'next';
import { env } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  if (!env.isProduction) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: ['/lease', '/buildings/', '/inquiry', '/privacy'], disallow: ['/admin', '/api', '/q/', '/media/'] },
    sitemap: `${env.baseUrl}/sitemap.xml`,
  };
}
