'use client';
import { useEffect, useState } from 'react';
import { sendEvent } from '@/lib/attribution-client';

/** 모바일 하단 고정 연락 버튼. 입력창에 포커스가 있으면 숨겨 키보드·입력란을 가리지 않는다. */
export function ContactBar({ phone, kakaoUrl, buildingId, formAnchor = '#inquiry' }:
  { phone: string | null; kakaoUrl: string | null; buildingId?: string; formAnchor?: string }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      setHidden(['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    };
    const off = () => setHidden(false);
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => { document.removeEventListener('focusin', on); document.removeEventListener('focusout', off); };
  }, []);
  return (
    <div className={`contact-bar${hidden ? ' hidden' : ''}`} role="region" aria-label="문의 바로가기">
      {phone && (
        <a className="btn secondary" href={`tel:${phone.replace(/[^\d+]/g, '')}`} onClick={() => sendEvent('click_phone', { building_id: buildingId })}>
          전화하기
        </a>
      )}
      {kakaoUrl && (
        <a className="btn secondary" href={kakaoUrl} target="_blank" rel="noopener" onClick={() => sendEvent('click_kakao', { building_id: buildingId })}>
          카카오 상담
        </a>
      )}
      <a className="btn" href={formAnchor}>상담 신청</a>
    </div>
  );
}

export function PhoneLink({ phone, buildingId, className = 'btn secondary', children }:
  { phone: string; buildingId?: string; className?: string; children?: React.ReactNode }) {
  return (
    <a className={className} href={`tel:${phone.replace(/[^\d+]/g, '')}`} onClick={() => sendEvent('click_phone', { building_id: buildingId })}>
      {children ?? `전화 ${phone}`}
    </a>
  );
}

export function KakaoLink({ url, buildingId }: { url: string; buildingId?: string }) {
  return (
    <a className="btn secondary" href={url} target="_blank" rel="noopener" onClick={() => sendEvent('click_kakao', { building_id: buildingId })}>
      카카오 상담
    </a>
  );
}
