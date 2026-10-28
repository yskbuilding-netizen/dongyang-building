import { notFound } from 'next/navigation';
import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { env } from '@/lib/env';
import { area, dateK, dateTimeK } from '@/lib/format';
import { PUBLISH, RECRUIT } from '@/lib/labels';
import { publishChecks } from '@/lib/listing-checks';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { AmountInput } from '@/components/admin/AmountInput';
import { CopyButton } from '@/components/CopyButton';
import { setListingPublish, setListingSpaces, setRecruitState, updateListing, updateListingPrivate, verifyListing } from '@/lib/actions/listings';

const PUB_T: Record<string, [string, string, boolean][]> = {
  draft: [['review', '검토 요청', false], ['archived', '보관', false]],
  review: [['public', '승인·공개', true], ['draft', '초안으로', false]],
  public: [['private', '비공개 전환', false], ['archived', '보관', false]],
  private: [['public', '다시 공개', true], ['review', '검토 요청', false], ['archived', '보관', false]],
  archived: [['draft', '초안으로 복원', true]],
};
const REC_T: Record<string, [string, string][]> = {
  recruiting: [['negotiating', '협의 중'], ['contracted', '계약 완료'], ['withdrawn', '모집 철회'], ['hold', '재확인 보류']],
  negotiating: [['recruiting', '모집 중으로'], ['contracted', '계약 완료'], ['withdrawn', '모집 철회'], ['hold', '재확인 보류']],
  hold: [['recruiting', '모집 재개'], ['negotiating', '협의 중'], ['withdrawn', '모집 철회']],
  withdrawn: [['recruiting', '모집 재개 (관리자)']],
  contracted: [],
};
const VAT_OPTS = [['separate', '부가세 별도'], ['included', '부가세 포함'], ['not_applicable', '해당 없음'], ['unconfirmed', '미확인']];

export default async function ListingAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireStaff();
  const d = await staffDb(s, async (c) => {
    const l = await one<Record<string, any>>(c, `select l.*, vs.is_live, vs.verify_overdue, vs.stale_hidden, vs.mandate_expired,
      (select name from bsn.staff where id = l.verified_by) as verifier, (select name from bsn.staff where id = l.approved_by) as approver
      from bsn.listings l join bsn.v_listing_state vs on vs.id = l.id where l.id = $1`, [id]);
    if (!l) return null;
    return {
      l,
      b: (await one<{ id: string; name: string }>(c, 'select id, name from bsn.buildings where id = $1', [l.building_id]))!,
      canEdit: (await one<{ ok: boolean }>(c, 'select bsn.can_edit_building($1) as ok', [l.building_id]))!.ok,
      spaces: await many<Record<string, any>>(c, `select s.*, exists(select 1 from bsn.listing_spaces ls where ls.listing_id = $1 and ls.space_id = s.id) as linked
        from bsn.spaces s where s.building_id = $2 order by s.floor_order`, [id, l.building_id]),
      overlaps: await many<{ id: string; recruit_state: string; publish_state: string }>(c, `select distinct o.id, o.recruit_state, o.publish_state from bsn.listing_spaces ls
        join bsn.listing_spaces os on os.space_id = ls.space_id and os.listing_id <> ls.listing_id join bsn.listings o on o.id = os.listing_id
        where ls.listing_id = $1 order by o.id`, [id]),
      priv: await one<Record<string, any>>(c, 'select * from bsn.listing_private where listing_id = $1', [id]),
      checks: await publishChecks(c, id),
      history: s.isAdmin ? await many<{ at: string; staff_id: string | null; action: string; changes: Record<string, [unknown, unknown]> }>(c,
        `select at, (select name from bsn.staff where id = a.staff_id) as staff_id, action, changes from bsn.audit_logs a
         where (entity = 'listings' and entity_id = $1) or (entity = 'listing_spaces' and entity_id like $1 || '/%') order by at desc limit 30`, [id]) : [],
      inquiryCount: (await one<{ n: number }>(c, 'select count(*)::int as n from bsn.inquiries where listing_id = $1', [id]))!.n,
    };
  });
  if (!d) notFound();
  const { l, b, canEdit, spaces, overlaps, priv, checks, history } = d;
  const lock = !canEdit || l.recruit_state === 'contracted';
  const share = `${env.baseUrl}/buildings/${b.id}?listing=${l.id}`;
  const legal = checks.filter((x) => x.level === 'legal'), ops = checks.filter((x) => x.level === 'ops'), warn = checks.filter((x) => x.level === 'warn');

  return (
    <>
      <p className="small"><a href={`/admin/buildings/${b.id}#listings`}>← {b.id} {b.name}</a></p>
      <h1>모집건 {l.id}{l.title ? ` · ${l.title}` : ''}</h1>
      <Flash sp={sp} />
      <div className="row">
        <span className="badge dark">게시: {PUBLISH[l.publish_state]}</span>
        <span className="badge dark">모집: {RECRUIT[l.recruit_state]}</span>
        {l.is_live ? <span className="badge ok">공개 목록 노출 중</span> : <span className="badge">공개 목록 미노출</span>}
        {l.verify_overdue && <span className="badge warn">재확인 예정일 경과</span>}
        {l.stale_hidden && <span className="badge bad">허용 기간 초과로 노출 보류</span>}
        {l.mandate_expired && <span className="badge bad">의뢰 유효기간 만료</span>}
        {l.changed_since_approval && <span className="badge warn">승인 후 조건 변경됨</span>}
      </div>
      {l.hold_reason && <p className="notice warn" style={{ marginTop: 10 }}>보류 사유: {l.hold_reason}</p>}
      <p className="row small" style={{ marginTop: 8 }}>공유 링크 <code>{share}</code> <CopyButton text={share} label="링크 복사" /></p>
      <p className="tiny muted">최종 확인 {l.last_verified_at ? `${dateTimeK(l.last_verified_at)} (${l.verifier ?? '-'})` : '없음'} · 다음 확인 {l.next_verify_due ? dateK(l.next_verify_due) : '-'}
        {' '}· 공개 승인 {l.approved_at ? `${dateTimeK(l.approved_at)} (${l.approver ?? '-'})` : '없음'} · 관련 문의 {d.inquiryCount}건</p>

      <h2>상태 변경</h2>
      <div className="row">
        {canEdit && (PUB_T[l.publish_state] ?? []).filter(([, , a]) => !a || s.isAdmin).map(([to, label]) => (
          <form key={to} action={setListingPublish}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="state" value={to} />
            <Submit className="btn secondary small">{label}</Submit></form>))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {canEdit && (REC_T[l.recruit_state] ?? []).filter(([to]) => l.recruit_state !== 'withdrawn' || s.isAdmin || to !== 'recruiting').map(([to, label]) => (
          <form key={to} action={setRecruitState} className="row">
            <input type="hidden" name="id" value={l.id} /><input type="hidden" name="state" value={to} />
            {to === 'hold' && <input name="reason" type="text" placeholder="보류 사유" style={{ maxWidth: 180, minHeight: 34 }} />}
            <Submit className={`btn small ${to === 'contracted' ? 'danger' : 'secondary'}`}
              confirm={to === 'contracted' ? '계약 완료로 확정합니다. 겹치는 공간의 다른 모집건은 재확인 보류로 전환됩니다. 진행할까요?' : undefined}>{label}</Submit>
          </form>))}
        {canEdit && !['contracted', 'withdrawn'].includes(l.recruit_state) && (
          <form action={verifyListing} className="row"><input type="hidden" name="id" value={l.id} />
            {l.recruit_state === 'hold' && <label className="check small"><input type="checkbox" name="release_hold" /> 보류 해제</label>}
            <Submit className="btn small">조건 확인 완료 (오늘)</Submit></form>)}
      </div>
      {overlaps.length > 0 && <p className="small" style={{ marginTop: 8 }}>같은 공간을 포함한 다른 모집건: {overlaps.map((o) => <a key={o.id} href={`/admin/listings/${o.id}`} style={{ marginRight: 8 }}>{o.id} ({RECRUIT[o.recruit_state]})</a>)}</p>}

      <h2>공개 검증</h2>
      {checks.length === 0 ? <p className="notice ok">필수값이 모두 입력되었습니다.</p> : (
        <div className="stack">
          {legal.length > 0 && <div className="notice bad"><b>법정 표시 항목 (공개 차단)</b><ul>{legal.map((x, i) => <li key={i}>{x.message}</li>)}</ul></div>}
          {ops.length > 0 && <div className="notice bad"><b>BSN 운영 필수값 (공개 차단)</b><ul>{ops.map((x, i) => <li key={i}>{x.message}</li>)}</ul></div>}
          {warn.length > 0 && <div className="notice warn"><b>권장·참고</b><ul>{warn.map((x, i) => <li key={i}>{x.message}</li>)}</ul></div>}
          <p className="tiny muted">법정 항목은 공인중개사법 시행령 제17조의2 및 국토교통부 고시 기준으로 구성했으며, 공개 전 현행 고시 원문 확인이 필요합니다 (docs/legal-checklist.md).</p>
        </div>
      )}

      <h2>공간 구성</h2>
      <form action={setListingSpaces} className="stack">
        <input type="hidden" name="id" value={l.id} />
        <fieldset disabled={lock}><legend>포함 공간 (2개 이상이면 일괄·통임대)</legend>
          {spaces.map((x) => <label key={x.id} className="check"><input type="checkbox" name="space" value={x.id} defaultChecked={x.linked} /> {x.floor_label} {x.unit_name ?? ''} · 전용 {area(x.exclusive_area_m2)}</label>)}
        </fieldset>
        {!lock && <Submit className="btn small secondary">공간 구성 저장</Submit>}
      </form>

      <h2>임대 조건</h2>
      <form action={updateListing} className="stack">
        <input type="hidden" name="id" value={l.id} />
        <fieldset disabled={lock} style={{ border: 0, padding: 0 }} className="stack">
          <div className="form-grid three">
            <div><label className="f">모집 제목 (선택)</label><input name="title" type="text" defaultValue={l.title ?? ''} maxLength={80} /></div>
            <div><label className="f">탐색용 공간 유형</label><select name="space_type" defaultValue={l.space_type}>
              <option value="office">사무실</option><option value="retail">상가</option><option value="medical">병·의원</option>
              <option value="warehouse">창고</option><option value="whole_building">통건물</option><option value="other">기타</option></select></div>
            <div><label className="f">거래 형태</label><select name="deal_type" defaultValue={l.deal_type}><option>월세</option><option>전세</option><option>임대(기타)</option></select></div>
            <AmountInput name="deposit" label="보증금" status={l.deposit_status} value={l.deposit_krw} />
            <AmountInput name="rent" label="월 임대료" status={l.rent_status} value={l.rent_krw} />
            <div><label className="f">월세 부가세</label><select name="rent_vat" defaultValue={l.rent_vat}>{VAT_OPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <AmountInput name="mgmt" label="관리비 (월)" status={l.mgmt_status} value={l.mgmt_krw} allowFree />
            <div><label className="f">관리비 부가세</label><select name="mgmt_vat" defaultValue={l.mgmt_vat}>{VAT_OPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="f">관리비 산정 방식</label><input name="mgmt_basis" type="text" defaultValue={l.mgmt_basis ?? ''} placeholder="예: 전용 3.3㎡당 ○원, 정액" /></div>
            <div><label className="f">관리비 포함 항목</label><input name="mgmt_included" type="text" defaultValue={l.mgmt_included ?? ''} placeholder="예: 공용 전기·청소·승강기 유지" /></div>
            <div><label className="f">관리비 별도 항목</label><input name="mgmt_excluded" type="text" defaultValue={l.mgmt_excluded ?? ''} placeholder="예: 전용 전기·수도·가스" /></div>
            <div><label className="f">입주 가능</label><select name="move_in_kind" defaultValue={l.move_in_kind}>
              <option value="immediate">즉시</option><option value="date">날짜 지정</option><option value="negotiable">협의</option><option value="unconfirmed">미확인</option></select></div>
            <div><label className="f">입주 가능일 (날짜 지정 시)</label><input name="move_in_date" type="date" defaultValue={l.move_in_date ?? ''} /></div>
          </div>
          <label className="check"><input type="checkbox" name="price_negotiable" defaultChecked={l.price_negotiable} /> 표시 금액 기준 조건 협의 가능 (가격 표시를 대체하지 않음)</label>
          <label className="check"><input type="checkbox" name="accept_inquiries_while_negotiating" defaultChecked={l.accept_inquiries_while_negotiating} /> 협의 중에도 추가 문의 받기</label>
          <div className="form-grid two">
            <div><label className="f">가능 업종 참고 설명</label><input name="allowed_use_note" type="text" defaultValue={l.allowed_use_note ?? ''} />
              <div className="hint">참고 설명입니다. 인허가 확인 결과는 오른쪽에 별도로 기록하세요.</div></div>
            <div><label className="f">인허가 확인 결과</label><select name="permit_check" defaultValue={l.permit_check}>
              <option value="unchecked">미확인</option><option value="confirmed_possible">담당 기관 확인: 가능</option>
              <option value="confirmed_impossible">담당 기관 확인: 불가</option><option value="conditional">조건부</option></select>
              <input name="permit_check_note" type="text" defaultValue={l.permit_check_note ?? ''} placeholder="확인 기관·일자" style={{ marginTop: 6 }} /></div>
          </div>
          <div><label className="f">공간 설명</label><textarea name="description" defaultValue={l.description ?? ''} maxLength={2000} />
            <div className="hint">확인된 사실만 작성하세요. 확인하지 않은 역 도보 시간·업종 가능 여부를 사실처럼 쓰지 않습니다.</div></div>
          <fieldset><legend>광고 의뢰 확인</legend>
            <label className="check"><input type="checkbox" name="ad_mandate_confirmed" defaultChecked={l.ad_mandate_confirmed} /> 의뢰인(건물주 등)으로부터 이 조건의 광고 의뢰를 확인함</label>
            <div className="form-grid two" style={{ marginTop: 8 }}>
              <div><label className="f">확인 근거 (보관 위치)</label><input name="ad_mandate_ref" type="text" defaultValue={l.ad_mandate_ref ?? ''} placeholder="예: 2026-10-20 문자, 의뢰서 폴더" /></div>
              <div><label className="f">의뢰 유효기간</label><input name="ad_mandate_valid_until" type="date" defaultValue={l.ad_mandate_valid_until ?? ''} /></div>
            </div>
          </fieldset>
          <label className="check"><input type="checkbox" name="verify_now" /> 이 조건을 오늘 의뢰인에게 확인함 (최종 확인일 갱신)</label>
        </fieldset>
        {!lock && <Submit>조건 저장</Submit>}
        {l.recruit_state === 'contracted' && <p className="notice">계약 완료된 모집건은 수정할 수 없습니다. 공간이 다시 비면 이 모집건을 보관하고 새 모집건을 만드세요.</p>}
      </form>

      {priv && canEdit && (
        <details className="box" style={{ marginTop: 16 }}>
          <summary>내부 정보 (공개되지 않음)</summary>
          <form action={updateListingPrivate} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={l.id} />
            <div><label className="f">내부 협상 하한선</label><textarea name="negotiation_floor_note" defaultValue={priv.negotiation_floor_note ?? ''} /></div>
            <div><label className="f">수수료 메모</label><textarea name="commission_note" defaultValue={priv.commission_note ?? ''} /></div>
            <div><label className="f">내부 메모</label><textarea name="internal_memo" defaultValue={priv.internal_memo ?? ''} /></div>
            <Submit className="btn small">저장</Submit>
          </form>
        </details>
      )}

      {history.length > 0 && (
        <>
          <h2>변경 이력</h2>
          <div className="scroll-x"><table className="t">
            <thead><tr><th>시각</th><th>직원</th><th>변경</th></tr></thead>
            <tbody>{history.map((h, i) => (
              <tr key={i}><td className="small">{dateTimeK(h.at)}</td><td className="small">{h.staff_id ?? '시스템'}</td>
                <td className="tiny">{Object.entries(h.changes).filter(([k]) => !['updated_at'].includes(k)).map(([k, [a, b2]]) => <div key={k}><b>{k}</b>: {JSON.stringify(a)} → {JSON.stringify(b2)}</div>)}</td></tr>))}</tbody>
          </table></div>
        </>
      )}
    </>
  );
}
