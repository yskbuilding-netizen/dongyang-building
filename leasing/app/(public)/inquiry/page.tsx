import type { Metadata } from 'next';
import { connection } from 'next/server';
import { loadPublicSettings } from '@/lib/public-data';
import { newFormTokens, retentionText } from '@/lib/form-token';
import { InquiryForm } from '@/components/InquiryForm';
import { ContactBar } from '@/components/ContactBar';

export const metadata: Metadata = { title: '임대 조건 상담', alternates: { canonical: '/inquiry' } };

export default async function GeneralInquiryPage() {
  await connection();
  const s = await loadPublicSettings();
  return (
    <div className="has-contact-bar">
      <main className="wrap" style={{ paddingTop: 20, maxWidth: 720 }}>
        <h1>임대 조건 상담</h1>
        <p className="muted">찾는 지역·면적·예산·입주 시점을 남겨주시면 BSN 담당 팀이 조건에 맞는 공간을 확인해 연락드립니다.</p>
        {s.business_hours_note && <p className="small">상담 운영시간: {s.business_hours_note}</p>}
        <div id="inquiry" className="card"><div className="card-body">
          <InquiryForm kind="general" consentVersion={s.privacy_consent_version} {...newFormTokens()}
            retentionText={retentionText(s.inquiry_retention_days)} policyConfirmed={s.privacy_policy_confirmed} />
        </div></div>
      </main>
      <ContactBar phone={s.brokerage_phone} kakaoUrl={s.kakao_channel_url} />
    </div>
  );
}
