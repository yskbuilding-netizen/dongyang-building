'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { submitInquiry } from '@/lib/actions/public';
import { readTouches } from '@/lib/attribution-client';
import type { InquiryState } from '@/lib/inquiry';

type Props = {
  kind: 'listing' | 'building' | 'general' | 'visit_request';
  buildingId?: string;
  listingId?: string;
  targetLabel?: string;
  consentVersion: string;
  formIssued: string;
  idempotencyKey: string;
  retentionText: string;
  policyConfirmed: boolean;
  allowVisit?: boolean;
  listingOptions?: { id: string; label: string }[];
};

export function InquiryForm(p: Props) {
  const [state, action, pending] = useActionState<InquiryState, FormData>(submitInquiry, null);
  const [kind, setKind] = useState(p.kind);
  const [listingId, setListingId] = useState(p.listingId ?? '');
  const ftRef = useRef<HTMLInputElement>(null);
  const ltRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = readTouches();
    if (ftRef.current) ftRef.current.value = t.first ? JSON.stringify(t.first) : '';
    if (ltRef.current) ltRef.current.value = t.last ? JSON.stringify(t.last) : '';
  });
  useEffect(() => { if (state) resultRef.current?.focus(); }, [state]);

  if (state?.ok) {
    return (
      <div ref={resultRef} tabIndex={-1} className="notice ok" role="status">
        <strong>문의가 접수되었습니다.</strong>
        <p>접수번호 <b>{state.number}</b></p>
        <p className="small">
          {kind === 'visit_request'
            ? '방문 상담 일정 요청이 접수되었습니다. 담당자가 연락해 일정을 확정하기 전에는 예약이 완료된 것이 아닙니다.'
            : '담당자가 확인 후 남겨주신 연락처로 연락드립니다.'}
        </p>
      </div>
    );
  }
  const fe = state && !state.ok ? state.fieldErrors ?? {} : {};
  const v = state && !state.ok ? state.values ?? {} : {};
  const effectiveKind = kind === 'visit_request' ? 'visit_request' : listingId ? 'listing' : p.buildingId ? 'building' : 'general';

  return (
    <form key={JSON.stringify(v)} action={action} className="stack" noValidate aria-describedby="inq-help">
      <input type="hidden" name="idempotency_key" value={p.idempotencyKey} />
      <input type="hidden" name="kind" value={effectiveKind} />
      <input type="hidden" name="building_id" value={p.buildingId ?? ''} />
      <input type="hidden" name="listing_id" value={listingId} />
      <input type="hidden" name="consent_version" value={p.consentVersion} />
      <input type="hidden" name="form_issued" value={p.formIssued} />
      <input type="hidden" name="first_touch" ref={ftRef} />
      <input type="hidden" name="last_touch" ref={ltRef} />
      <div className="hp" aria-hidden="true"><label>웹사이트<input name="website" tabIndex={-1} autoComplete="off" /></label></div>

      {!p.policyConfirmed && (
        <p className="notice warn small">검수용 안내: 개인정보 보유기간·동의 문구는 BSN 확정 전 초안입니다.</p>
      )}
      {p.allowVisit && (
        <div className="row" role="radiogroup" aria-label="문의 유형">
          <label className="check"><input type="radio" name="_k" checked={kind !== 'visit_request'} onChange={() => setKind(p.kind)} /> 문의하기</label>
          <label className="check"><input type="radio" name="_k" checked={kind === 'visit_request'} onChange={() => setKind('visit_request')} /> 방문 상담 신청</label>
        </div>
      )}
      {p.listingOptions && p.listingOptions.length > 0 ? (
        <div>
          <label className="f" htmlFor="inq-listing">관심 공간</label>
          <select id="inq-listing" value={listingId} onChange={(e) => setListingId(e.target.value)}>
            <option value="">건물 전체 / 아직 정하지 않음</option>
            {p.listingOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
      ) : p.targetLabel ? <p className="small muted">문의 대상: {p.targetLabel}</p> : null}

      <div className="form-grid two">
        <div>
          <label className="f" htmlFor="inq-phone">전화번호 <span className="req">*</span></label>
          <input id="inq-phone" name="contact_phone" defaultValue={v.contact_phone} type="tel" inputMode="tel" autoComplete="tel" maxLength={20}
            placeholder="010-0000-0000" aria-invalid={!!fe.contact_phone} aria-describedby="inq-phone-h" />
          <div className="hint" id="inq-phone-h">{fe.contact_phone ?? '전화번호 또는 이메일 중 하나는 필수입니다.'}</div>
        </div>
        <div>
          <label className="f" htmlFor="inq-email">이메일 (선택)</label>
          <input id="inq-email" name="contact_email" defaultValue={v.contact_email} type="email" autoComplete="email" maxLength={254} aria-invalid={!!fe.contact_email} />
          {fe.contact_email && <div className="hint">{fe.contact_email}</div>}
        </div>
        <div>
          <label className="f" htmlFor="inq-name">이름 또는 호칭 (선택)</label>
          <input id="inq-name" name="contact_name" defaultValue={v.contact_name} type="text" autoComplete="name" maxLength={40} />
        </div>
        <div>
          <label className="f" htmlFor="inq-use">희망 업종 (선택)</label>
          <input id="inq-use" name="desired_use" defaultValue={v.desired_use} type="text" maxLength={100} placeholder="예: 사무실, 의원" />
        </div>
        <div>
          <label className="f" htmlFor="inq-area">희망 면적 (선택)</label>
          <input id="inq-area" name="desired_area" defaultValue={v.desired_area} type="text" maxLength={50} placeholder="예: 100㎡ 내외" />
        </div>
        <div>
          <label className="f" htmlFor="inq-move">희망 입주 시점 (선택)</label>
          <input id="inq-move" name="desired_move_in" defaultValue={v.desired_move_in} type="text" maxLength={50} placeholder="예: 3개월 이내" />
        </div>
      </div>
      {kind === 'visit_request' && (
        <div>
          <label className="f" htmlFor="inq-visit">희망 방문 일정 (선택)</label>
          <input id="inq-visit" name="visit_preference" defaultValue={v.visit_preference} type="text" maxLength={200} placeholder="예: 평일 오후, 다음 주 화요일 이후" />
          <div className="hint">일정 요청이며, 담당자가 연락해 확정합니다.</div>
        </div>
      )}
      <div>
        <label className="f" htmlFor="inq-msg">문의 내용 (선택)</label>
        <textarea id="inq-msg" name="message" defaultValue={v.message} maxLength={2000} />
      </div>

      <fieldset>
        <legend>개인정보 수집·이용 동의</legend>
        <div className="small" id="inq-help">
          <p>· 목적: 임대 상담 및 문의 처리(연락, 현장 안내 일정 조율)</p>
          <p>· 항목: 전화번호 또는 이메일(필수 중 택1), 이름·희망 조건·문의 내용(입력 시), 유입 경로(광고·QR 구분값)</p>
          <p>· 보유·이용 기간: {p.retentionText}</p>
          <p>· 동의를 거부할 수 있으며, 거부 시 온라인 문의 접수가 불가합니다(전화 상담은 가능).</p>
          <p><a href="/privacy" target="_blank">개인정보 처리 안내 전문</a></p>
        </div>
        <label className="check">
          <input type="checkbox" name="consent_required" aria-invalid={!!fe.consent_required} />
          <span>[필수] 상담 처리를 위한 개인정보 수집·이용에 동의합니다.</span>
        </label>
        {fe.consent_required && <div className="hint" style={{ color: 'var(--bad-ink)' }}>{fe.consent_required}</div>}
        <label className="check" style={{ marginTop: 8 }}>
          <input type="checkbox" name="marketing_consent" />
          <span>[선택] 다른 매물·서비스 안내(마케팅) 수신에 동의합니다. 동의하지 않아도 상담은 진행됩니다.</span>
        </label>
      </fieldset>

      <div ref={resultRef} tabIndex={-1} aria-live="polite">
        {state && !state.ok && <p className="notice bad" role="alert">{state.error}</p>}
      </div>
      <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
        {pending ? '접수 중…' : kind === 'visit_request' ? '방문 상담 요청하기' : '문의 접수하기'}
      </button>
    </form>
  );
}
