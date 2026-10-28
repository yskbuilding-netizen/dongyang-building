import { notFound } from 'next/navigation';
import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { dateTimeK } from '@/lib/format';
import { INQ_KIND, INQ_STATUS } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { assignInquiry, updateInquiry } from '@/lib/actions/inquiries';

const toLocal = (d: string | null) => d ? new Date(new Date(d).getTime() + 9 * 3600_000).toISOString().slice(0, 16) : '';

export default async function InquiryDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const s = await requireStaff();
  const d = await staffDb(s, async (c) => {
    const i = await one<Record<string, any>>(c, `select i.*, st.name as assignee, b.name as building_name from bsn.inquiries i
      left join bsn.staff st on st.id = i.assigned_to left join bsn.buildings b on b.id = i.building_id where i.id = $1`, [id]);
    if (!i) return null;
    return {
      i,
      events: await many<{ at: string; kind: string; from_value: string | null; to_value: string | null; note: string | null; who: string | null }>(c,
        `select e.at, e.kind, e.from_value, e.to_value, e.note, st.name as who from bsn.inquiry_events e left join bsn.staff st on st.id = e.staff_id
         where e.inquiry_id = $1 order by e.at desc`, [id]),
      staff: await many<{ id: string; name: string }>(c, "select id, name from bsn.staff where status = 'active' order by name"),
      dups: await many<{ id: string; number: string | null; status: string; created_at: string; visible: boolean }>(c, 'select * from bsn.inquiry_duplicates($1)', [id]),
      notes: await many<{ status: string; attempts: number; last_error: string | null }>(c, 'select status, attempts, last_error from bsn.notifications where inquiry_id = $1', [id]),
    };
  });
  if (!d) notFound();
  const { i, events, staff, dups } = d;
  const staffName = (v: string | null) => staff.find((x) => x.id === v)?.name ?? v ?? '-';
  const touch = (t: Record<string, string> | null) => t ? Object.entries(t).filter(([k]) => k !== 'at').map(([k, v]) => `${k}=${v}`).join(' · ') : '없음 (알 수 없음)';

  return (
    <>
      <p className="small"><a href="/admin/inquiries">← 문의 접수함</a></p>
      <h1>{i.number}</h1>
      <Flash sp={sp} />
      <div className="row"><span className="badge dark">{INQ_STATUS[i.status]}</span><span className="badge">{INQ_KIND[i.kind]}</span>
        {i.anonymized_at && <span className="badge">개인정보 익명화됨</span>}
        {d.notes.some((n) => n.status === 'failed') && <span className="badge bad">알림 발송 실패 (접수는 정상 저장됨)</span>}</div>

      <div className="grid2" style={{ marginTop: 12 }}>
        <div className="card card-body">
          <h3>연락처 (개인정보 — 외부 공유 금지)</h3>
          <dl className="kv">
            <dt>전화</dt><dd>{i.contact_phone ? <a href={`tel:${i.contact_phone}`}>{i.contact_phone}</a> : '-'}</dd>
            <dt>이메일</dt><dd>{i.contact_email ?? '-'}</dd>
            <dt>이름·호칭</dt><dd>{i.contact_name ?? '-'}</dd>
            <dt>마케팅 동의</dt><dd>{i.marketing_consent ? `동의 (${dateTimeK(i.marketing_consent_at)})` : '미동의'}</dd>
            <dt>필수 동의</dt><dd>{dateTimeK(i.consent_required_at)} · 문구 {i.consent_version}</dd>
          </dl>
          {dups.length > 0 && <p className="notice warn small" style={{ marginTop: 10 }}>같은 연락처의 다른 문의 {dups.length}건 (자동 병합하지 않음):{' '}
            {dups.map((x) => x.visible ? <a key={x.id} href={`/admin/inquiries/${x.id}`} style={{ marginRight: 6 }}>{x.number}({INQ_STATUS[x.status]})</a> : <span key={x.id} style={{ marginRight: 6 }}>권한 밖 문의({INQ_STATUS[x.status]})</span>)}</p>}
        </div>
        <div className="card card-body">
          <h3>문의 내용</h3>
          <dl className="kv">
            <dt>관심 건물</dt><dd>{i.building_id ? <a href={`/admin/buildings/${i.building_id}`}>{i.building_id} {i.building_name}</a> : '일반 상담'}</dd>
            <dt>관심 모집건</dt><dd>{i.listing_id ? <a href={`/admin/listings/${i.listing_id}`}>{i.listing_id}</a> : '-'}</dd>
            <dt>희망 업종</dt><dd>{i.desired_use ?? '-'}</dd><dt>희망 면적</dt><dd>{i.desired_area ?? '-'}</dd>
            <dt>희망 입주</dt><dd>{i.desired_move_in ?? '-'}</dd>
            {i.kind === 'visit_request' && <><dt>방문 희망</dt><dd>{i.visit_preference ?? '-'} <span className="badge warn">요청 — 확정 아님</span></dd></>}
          </dl>
          {i.message && <p style={{ whiteSpace: 'pre-line', marginTop: 8 }}>{i.message}</p>}
          <p className="tiny muted" style={{ marginTop: 8 }}>최초 유입: {touch(i.first_touch)}<br />문의 직전 유입: {touch(i.last_touch)}{i.qr_code && <><br />QR: {i.qr_code}</>}</p>
        </div>
      </div>

      <h2>담당자</h2>
      <form action={assignInquiry} className="row">
        <input type="hidden" name="id" value={i.id} />
        <span>현재: {i.assignee ?? '미배정'} <span className="tiny muted">({i.assigned_reason ?? '-'})</span></span>
        <select name="staff_id" defaultValue={i.assigned_to ?? ''} style={{ maxWidth: 200 }}>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <input name="note" type="text" placeholder="배정 사유 (선택)" style={{ maxWidth: 220 }} />
        <Submit className="btn small secondary">배정</Submit>
      </form>

      <h2>상담 진행 기록</h2>
      <form action={updateInquiry} className="stack card card-body">
        <input type="hidden" name="id" value={i.id} />
        <div className="form-grid three">
          <div><label className="f">처리 상태</label><select name="status" defaultValue={i.status}>{Object.entries(INQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="f">유효 문의 여부</label><select name="is_valid" defaultValue={i.is_valid === true ? 'yes' : i.is_valid === false ? 'no' : ''}>
            <option value="">미판정</option><option value="yes">유효 (실제 수요 확인)</option><option value="no">무효 (스팸·오접수 등)</option></select></div>
          <div><label className="f">방문 확정 일시 (담당자 확정 시)</label><input name="visit_scheduled_at" type="datetime-local" defaultValue={toLocal(i.visit_scheduled_at)} /></div>
          <div><label className="f">최종 제안·계약 건물 ID</label><input name="final_building_id" type="text" defaultValue={i.final_building_id ?? ''} placeholder="BSN-000" /></div>
          <div><label className="f">최종 모집건 ID</label><input name="final_listing_id" type="text" defaultValue={i.final_listing_id ?? ''} placeholder="L-000" /></div>
          <div><label className="f">계약 결과</label><input name="contract_result" type="text" defaultValue={i.contract_result ?? ''} /></div>
          <div style={{ gridColumn: '1 / -1' }}><label className="f">종료 사유 (종료 시 필수)</label><input name="close_reason" type="text" defaultValue={i.close_reason ?? ''} placeholder="예: 다른 지역 계약, 예산 불일치, 연락 두절" /></div>
        </div>
        <div className="form-grid two">
          <div><label className="f">기록 유형</label><select name="note_kind" defaultValue="note"><option value="note">메모</option><option value="call">전화 결과</option><option value="kakao">카카오 상담 결과</option><option value="visit">현장 방문 결과</option></select></div>
          <div><label className="f">내용 (내부용)</label><textarea name="note" maxLength={2000} style={{ minHeight: 60 }} /></div>
        </div>
        <Submit>저장</Submit>
        <p className="tiny muted">방문 상태는 “방문 예정”과 “방문 완료”를 구분해 기록하세요. 집계의 현장 방문 지표에 사용됩니다.</p>
      </form>

      <h2>이력</h2>
      <ul className="small">{events.map((e, k) => (
        <li key={k}>{dateTimeK(e.at)} · {e.who ?? '시스템'} · {e.kind === 'status' ? `상태 ${INQ_STATUS[e.from_value ?? ''] ?? e.from_value} → ${INQ_STATUS[e.to_value ?? ''] ?? e.to_value}`
          : e.kind === 'assigned' ? `배정 ${staffName(e.from_value)} → ${staffName(e.to_value)}` : e.kind}{e.note ? ` — ${e.note}` : ''}</li>))}</ul>
    </>
  );
}
