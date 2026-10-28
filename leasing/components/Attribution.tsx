'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { recordTouch, sendEvent } from '@/lib/attribution-client';

/** 공개 페이지 방문 기록. 건물 ID 는 /buildings/BSN-001 경로에서만 추출한다. */
export function Attribution() {
  const pathname = usePathname();
  useEffect(() => {
    recordTouch();
    const m = pathname.match(/^\/buildings\/(BSN-\d+)/);
    const listing = new URLSearchParams(window.location.search).get('listing') ?? undefined;
    sendEvent('page_view', { building_id: m?.[1], listing_id: listing && /^L-\d+$/.test(listing) ? listing : undefined });
  }, [pathname]);
  return null;
}
