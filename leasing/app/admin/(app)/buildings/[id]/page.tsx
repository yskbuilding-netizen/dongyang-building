import { notFound } from 'next/navigation';
import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { env } from '@/lib/env';
import { amount, area, dateK, pyeong } from '@/lib/format';
import { LICENSE, MEDIA_CATEGORY, PUBLISH, QR_PLACEMENT, RECRUIT, RELATIONSHIP, USAGE_RIGHTS } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { BuildingFields } from '@/components/admin/BuildingFields';
import { AmountInput } from '@/components/admin/AmountInput';
import { CopyButton } from '@/components/CopyButton';
import {
  addVideoLink, createListing, createQr, endMandate, saveSpace, setAssignment, setBuildingPublish, toggleQr,
  updateBuilding, updateBuildingPrivate, updateMedia,
} from '@/lib/actions/buildings';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> };

const BUILDING_TRANSITIONS: Record<string, [string, string, boolean][]> = {
  draft: [['review', '검토 요청', false]],
  review: [['public', '승인·공개', true], ['draft', '초안으로', false]],
  public: [['private', '비공개 전환', false], ['archived', '보관', true]],
  private: [['public', '다시 공개', true], ['review', '검토 요청', false], ['archived', '보관', true]],
  archived: [['draft', '초안으로 복원', true]],
};

export default async function BuildingAdmin({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireStaff();
  const d = await staffDb(s, async (c) => {
    const b = await one<Record<string, any>>(c, 'select * from bsn.buildings where id = $1', [id]);
    if (!b) return null;
    return {
      b,
      canEdit: (await one<{ ok: boolean }>(c, 'select bsn.can_edit_building($1) as ok', [id]))!.ok,
      priv: await one<Record<string, any>>(c, 'select * from bsn.building_private where building_id = $1', [id]),
      assignments: await many<{ staff_id: string; kind: string; name: string }>(c,
        'select a.staff_id, a.kind, st.name from bsn.building_assignments a join bsn.staff st on st.id = a.staff_id where a.building_id = $1', [id]),
      staff: await many<{ id: string; name: string; license: string; status: string }>(c, "select id, name, license, status from bsn.staff where status = 'active' order by name"),
      spaces: await many<Record<string, any>>(c, 'select * from bsn.spaces where building_id = $1 order by floor_order, unit_name', [id]),
      listings: await many<Record<string, any>>(c,
        `select l.*, vs.is_live, vs.verify_overdue, vs.stale_hidden,
           (select string_agg(s.floor_label || coalesce(' ' || s.unit_name, ''), ' · ' order by s.floor_order) from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = l.id) as floors
         from bsn.listings l join bsn.v_listing_state vs on vs.id = l.id where l.building_id = $1 order by l.id`, [id]),
      media: await many<Record<string, any>>(c, 'select * from bsn.media where building_id = $1 order by space_id nulls first, sort_order, created_at', [id]),
      qrs: await many<Record<string, any>>(c, 'select * from bsn.qr_links where building_id = $1 order by code', [id]),
      campaigns: await many<{ id: string; name: string }>(c, 'select id, name from bsn.campaigns where building_id = $1 or building_id is null order by id', [id]),
      pubMedia: new Set((await many<{ id: string }>(c, 'select id from bsn.pub_media where building_id = $1', [id])).map((x) => x.id)),
    };
  });
  if (!d) notFound();
  const { b, canEdit, priv, assignments, staff, spaces, listings, media, qrs, campaigns, pubMedia } = d;
  const url = `${env.baseUrl}/buildings/${b.id}`;
  const primary = assignments.find((a) => a.kind === 'primary');
  const lock = !canEdit;

  return (
    <>
      <p className="small"><a href="/admin/buildings">← 건물 목록</a></p>
      <h1>{b.id} {b.name}</h1>
      <Flash sp={sp} />
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="badge dark">{PUBLISH[b.publish_state]}</span>
        <span className="badge">{RELATIONSHIP[b.relationship]}</span>
        {b.mandate_status === 'ended' && <span className="badge bad">의뢰 종료 {dateK(b.mandate_ended_at)}</span>}
        {b.is_sample && <span className="badge warn">검수용 샘플</span>}
        {!canEdit && <span className="badge warn">담당 건물이 아니어서 조회만 가능</span>}
      </div>
      <p className="row small">고정 주소 <code>{url}</code> <CopyButton text={url} label="링크 복사" />
        <a className="btn ghost small" href={`/buildings/${b.id}`} target="_blank">공개 페이지 보기</a>
        <a className="btn ghost small" href={`/admin/reports/${b.id}`}>건물주 보고서</a></p>
      {b.approved_at && <p className="tiny muted">건물 공개 승인 {dateK(b.approved_at)}</p>}

      <div className="row" style={{ margin: '12px 0' }}>
        {(BUILDING_TRANSITIONS[b.publish_state] ?? []).filter(([, , adm]) => !adm || s.isAdmin).map(([to, label]) => (
          <form key={to} action={setBuildingPublish}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="state" value={to} />
            <Submit className="btn secondary small">{label}</Submit></form>
        ))}
      </div>

      <details className="box" open>
        <summary>건물 정보</summary>
        <form action={updateBuilding} className="stack" style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={b.id} />
          <BuildingFields b={b as any} disabled={lock} />
          {!lock && <Submit>건물 정보 저장</Submit>}
        </form>
      </details>

      {priv && (
        <details className="box" style={{ marginTop: 12 }}>
          <summary>내부 정보 (공개되지 않음)</summary>
          <form action={updateBuildingPrivate} className="stack" style={{ marginTop: 12 }}>
            <input type="hidden" name="id" value={b.id} />
            <div className="form-grid three">
              <div><label className="f">건물주 성명</label><input name="owner_name" type="text" defaultValue={priv.owner_name ?? ''} /></div>
              <div><label className="f">건물주 연락처</label><input name="owner_phone" type="tel" defaultValue={priv.owner_phone ?? ''} /></div>
              <div><label className="f">건물주 이메일</label><input name="owner_email" type="email" defaultValue={priv.owner_email ?? ''} /></div>
            </div>
            <div><label className="f">내부 상세 주소</label><input name="address_full" type="text" defaultValue={priv.address_full ?? ''} /></div>
            <div className="form-grid two">
              <div><label className="f">건물관리 계약 (광고 의뢰와 별도 기록)</label><textarea name="management_contract_note" defaultValue={priv.management_contract_note ?? ''} /></div>
              <div><label className="f">수수료 약정</label><textarea name="commission_terms" defaultValue={priv.commission_terms ?? ''} /></div>
            </div>
            <div><label className="f">직원 내부 메모</label><textarea name="internal_memo" defaultValue={priv.internal_memo ?? ''} /></div>
            <Submit>내부 정보 저장</Submit>
          </form>
        </details>
      )}

      <h2>담당자</h2>
      <p>주 담당: {primary?.name ?? <span className="badge bad">미지정</span>} · 대체: {assignments.filter((a) => a.kind === 'backup').map((a) => a.name).join(', ') || '없음'}</p>
      {s.isAdmin && (
        <form action={setAssignment} className="row">
          <input type="hidden" name="id" value={b.id} />
          <label className="small">주 담당 <select name="primary" defaultValue={primary?.staff_id ?? ''}>
            <option value="">미지정</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name} ({LICENSE[x.license]})</option>)}</select></label>
          <label className="small">대체 담당(복수 선택) <select name="backup" multiple defaultValue={assignments.filter((a) => a.kind === 'backup').map((a) => a.staff_id)} style={{ minHeight: 80 }}>
            {staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <Submit className="btn small">담당자 저장</Submit>
        </form>
      )}
      <p className="tiny muted">공개 페이지에는 개업·소속공인중개사 자격의 주 담당자만 이름이 표시됩니다(중개보조원은 광고 표시 불가). 그 외에는 대표 연락처가 표시됩니다.</p>

      <h2 id="spaces">층·호실 (물리적 공간)</h2>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>ID</th><th>층</th><th>호실</th><th>전용</th><th>계약</th><th>방향</th><th></th></tr></thead>
        <tbody>{spaces.map((x) => (
          <tr key={x.id}>
            <td>{x.id}</td><td>{x.floor_label}</td><td>{x.unit_name ?? '-'}</td>
            <td className="num">{area(x.exclusive_area_m2)}<br /><span className="tiny muted">{pyeong(x.exclusive_area_m2)}</span></td>
            <td className="num">{x.contract_area_m2 ? area(x.contract_area_m2) : '-'}</td><td>{x.direction ?? '-'}</td>
            <td>{!lock && <details><summary className="small">수정</summary>
              <form action={saveSpace} className="stack" style={{ minWidth: 280, marginTop: 8 }}>
                <input type="hidden" name="building_id" value={b.id} /><input type="hidden" name="space_id" value={x.id} />
                <SpaceFields x={x} /><Submit className="btn small">저장</Submit>
              </form></details>}</td>
          </tr>))}</tbody>
      </table></div>
      {!lock && (
        <details className="box" style={{ marginTop: 10 }} open={spaces.length === 0}>
          <summary>공간 추가</summary>
          <form action={saveSpace} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="building_id" value={b.id} /><SpaceFields x={{}} /><Submit className="btn small">공간 등록</Submit>
          </form>
        </details>
      )}

      <h2 id="listings">임대 모집건</h2>
      <p className="small muted">한 모집건에 여러 공간을 묶으면 통임대가 됩니다. 같은 공간을 개별·통임대 모집건에 동시에 넣을 수 있으며, 한쪽이 계약되면 겹치는 모집건은 자동으로 재확인 보류됩니다.</p>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>ID</th><th>공간</th><th>보증금/월세</th><th>게시</th><th>모집</th><th>공개 노출</th><th>최종 확인</th></tr></thead>
        <tbody>{listings.map((l) => (
          <tr key={l.id}>
            <td><a href={`/admin/listings/${l.id}`}>{l.id}</a></td><td>{l.title ? `${l.title} · ` : ''}{l.floors ?? '-'}</td>
            <td className="small">{amount(l.deposit_status, l.deposit_krw)} / {amount(l.rent_status, l.rent_krw)}</td>
            <td>{PUBLISH[l.publish_state]}{l.changed_since_approval && <span className="badge warn">변경됨</span>}</td>
            <td>{RECRUIT[l.recruit_state]}</td>
            <td>{l.is_live ? <span className="badge ok">노출 중</span> : <span className="badge">미노출</span>}{l.stale_hidden && <span className="badge bad">재확인 기한 초과</span>}</td>
            <td className="small">{l.last_verified_at ? dateK(l.last_verified_at) : '-'}{l.verify_overdue && <span className="badge warn">확인 필요</span>}</td>
          </tr>))}</tbody>
      </table></div>
      {!lock && spaces.length > 0 && (
        <details className="box" style={{ marginTop: 10 }}>
          <summary>새 모집건</summary>
          <form action={createListing} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="building_id" value={b.id} />
            <fieldset><legend>포함 공간 (복수 선택 = 통임대)</legend>
              {spaces.filter((x) => !x.archived).map((x) => <label key={x.id} className="check"><input type="checkbox" name="space" value={x.id} /> {x.floor_label} {x.unit_name ?? ''} · {area(x.exclusive_area_m2)}</label>)}
            </fieldset>
            <div className="form-grid three">
              <div><label className="f">모집 제목 (선택)</label><input name="title" type="text" maxLength={80} placeholder="예: 2~3층 통임대" /></div>
              <div><label className="f">탐색용 공간 유형</label><select name="space_type" defaultValue="office">
                <option value="office">사무실</option><option value="retail">상가</option><option value="medical">병·의원</option>
                <option value="warehouse">창고</option><option value="whole_building">통건물</option><option value="other">기타</option></select></div>
              <div><label className="f">거래 형태</label><select name="deal_type" defaultValue="월세"><option>월세</option><option>전세</option><option>임대(기타)</option></select></div>
              <AmountInput name="deposit" label="보증금" status="unentered" value={null} />
              <AmountInput name="rent" label="월 임대료" status="unentered" value={null} />
            </div>
            <Submit className="btn small">초안 생성</Submit>
          </form>
        </details>
      )}

      <h2 id="media">사진·도면·영상</h2>
      <p className="small muted">원본은 항상 비공개 저장소에 보관되고, 공개용은 위치정보 등 메타데이터를 제거한 변환본만 제공합니다. 공개하려면 사용 권한을 확인하고, 도면은 개인정보·내부 자료 검토를 완료해야 합니다. AI 생성 이미지는 실제 건물 소개에 사용하지 마세요.</p>
      {!lock && (
        <form action="/admin/upload" method="post" encType="multipart/form-data" className="card card-body stack">
          <input type="hidden" name="building_id" value={b.id} />
          <div className="form-grid three">
            <div><label className="f">파일 (JPG·PNG·WEBP·PDF, 최대 20MB)</label><input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required multiple /></div>
            <div><label className="f">종류</label><select name="kind" defaultValue="photo"><option value="photo">사진</option><option value="floorplan">도면</option><option value="document">기타 서류(내부)</option></select></div>
            <div><label className="f">소속 공간 (건물 공용이면 비움)</label><select name="space_id" defaultValue=""><option value="">건물 전체·공용부</option>{spaces.map((x) => <option key={x.id} value={x.id}>{x.floor_label} {x.unit_name ?? ''}</option>)}</select></div>
            <div><label className="f">분류</label><select name="category" defaultValue="exterior">{Object.entries(MEDIA_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="f">촬영일</label><input name="shot_date" type="date" /></div>
            <div><label className="f">사용 권한</label><select name="usage_rights" defaultValue="unconfirmed">{Object.entries(USAGE_RIGHTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          </div>
          <p className="tiny muted">업로드 직후에는 내부 자료로 저장됩니다. 확인 후 아래 목록에서 공개로 전환하세요.</p>
          <button className="btn small" type="submit">업로드</button>
        </form>
      )}
      <div className="stack" style={{ marginTop: 10 }}>
        {media.map((m) => (
          <div key={m.id} className="card card-body row" style={{ alignItems: 'flex-start' }}>
            <div style={{ width: 120 }}>
              {m.kind === 'video_link' ? <a href={m.video_url} target="_blank" rel="noopener" className="small">영상 링크</a>
                : m.mime?.startsWith('image/') ? <a href={`/media/${m.id}?internal=1`} target="_blank"><img src={`/media/${m.id}?internal=1&v=public`} alt="" style={{ width: 120, height: 90, objectFit: 'cover', borderRadius: 6 }} /></a>
                : <a href={`/media/${m.id}?internal=1`} target="_blank" className="small">PDF 열기</a>}
              <div className="tiny" style={{ marginTop: 4 }}>{pubMedia.has(m.id) ? <span className="badge ok">공개 노출</span> : <span className="badge">비공개</span>}</div>
            </div>
            <form action={updateMedia} className="form-grid three" style={{ flex: 1 }}>
              <input type="hidden" name="building_id" value={b.id} /><input type="hidden" name="media_id" value={m.id} />
              <div><label className="f">설명</label><input name="caption" type="text" defaultValue={m.caption ?? ''} disabled={lock} /></div>
              <div><label className="f">분류</label><select name="category" defaultValue={m.category} disabled={lock}>{Object.entries(MEDIA_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className="f">소속 공간</label><select name="space_id" defaultValue={m.space_id ?? ''} disabled={lock}><option value="">건물 공용</option>{spaces.map((x) => <option key={x.id} value={x.id}>{x.floor_label} {x.unit_name ?? ''}</option>)}</select></div>
              <div><label className="f">공개 여부</label><select name="visibility" defaultValue={m.visibility} disabled={lock}><option value="internal">내부 자료</option><option value="public">공개</option></select></div>
              <div><label className="f">사용 권한</label><select name="usage_rights" defaultValue={m.usage_rights} disabled={lock}>{Object.entries(USAGE_RIGHTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className="f">촬영일</label><input name="shot_date" type="date" defaultValue={m.shot_date ?? ''} disabled={lock} /></div>
              <div><label className="f">정렬 순서</label><input name="sort_order" type="number" defaultValue={m.sort_order} disabled={lock} /></div>
              <label className="check"><input type="checkbox" name="privacy_reviewed" defaultChecked={m.privacy_reviewed} disabled={lock} /> 개인정보·내부자료 검토 완료</label>
              <label className="check"><input type="checkbox" name="is_representative" defaultChecked={m.is_representative} disabled={lock} /> 대표 사진</label>
              {!lock && <div className="row"><Submit className="btn small">저장</Submit>
                <label className="check tiny"><input type="checkbox" name="delete" /> 삭제</label></div>}
            </form>
          </div>
        ))}
      </div>
      {!lock && (
        <form action={addVideoLink} className="row" style={{ marginTop: 10 }}>
          <input type="hidden" name="building_id" value={b.id} />
          <input name="video_url" type="url" placeholder="영상 링크 (YouTube·Vimeo·Instagram)" style={{ maxWidth: 360 }} required />
          <input name="caption" type="text" placeholder="설명" style={{ maxWidth: 200 }} />
          <select name="space_id" defaultValue="" style={{ maxWidth: 160 }}><option value="">건물 공용</option>{spaces.map((x) => <option key={x.id} value={x.id}>{x.floor_label}</option>)}</select>
          <Submit className="btn small secondary">영상 링크 추가</Submit>
        </form>
      )}

      <h2 id="qr">QR 코드</h2>
      <p className="small muted">QR 에는 고정 주소(/q/코드)가 들어갑니다. 코드는 이 건물에서만 사용되며 다른 건물로 재할당할 수 없습니다. 배포 위치별로 다른 코드를 발급해 유입을 구분하세요.</p>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>코드</th><th>대상</th><th>배포 위치</th><th>상태</th><th>다운로드</th></tr></thead>
        <tbody>{qrs.map((q) => (
          <tr key={q.code}>
            <td>{q.code}<br /><span className="tiny muted">{env.baseUrl}/q/{q.code}</span></td>
            <td>{q.listing_id ? `모집건 ${q.listing_id}` : '건물'}</td>
            <td>{QR_PLACEMENT[q.placement]}{q.placement_note ? ` · ${q.placement_note}` : ''}</td>
            <td>{q.active ? '배포 중' : '배포 중단'}
              {!lock && <form action={toggleQr}><input type="hidden" name="code" value={q.code} /><input type="hidden" name="back" value={`/admin/buildings/${b.id}#qr`} />
                <input type="hidden" name="active" value={q.active ? 'false' : 'true'} /><button className="btn ghost small" type="submit">{q.active ? '중단 표시' : '배포 중 표시'}</button></form>}</td>
            <td className="row"><a className="btn ghost small" href={`/admin/qr-download/${q.code}?format=svg`}>SVG</a><a className="btn ghost small" href={`/admin/qr-download/${q.code}?format=png`}>PNG</a>
              <CopyButton text={`${env.baseUrl}/q/${q.code}`} label="주소 복사" /></td>
          </tr>))}</tbody>
      </table></div>
      {!lock && (
        <form action={createQr} className="row" style={{ marginTop: 10 }}>
          <input type="hidden" name="building_id" value={b.id} />
          <select name="placement" defaultValue="front_banner" style={{ maxWidth: 180 }}>{Object.entries(QR_PLACEMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="listing_id" defaultValue="" style={{ maxWidth: 200 }}><option value="">건물용 (현재 모집 공간 전체)</option>{listings.map((l) => <option key={l.id} value={l.id}>모집건 {l.id} {l.floors}</option>)}</select>
          <select name="campaign_id" defaultValue="" style={{ maxWidth: 180 }}><option value="">캠페인 없음 (building/qr)</option>{campaigns.map((x) => <option key={x.id} value={x.id}>{x.id} {x.name}</option>)}</select>
          <input name="placement_note" type="text" placeholder="위치 메모 (예: 정문 우측)" style={{ maxWidth: 200 }} />
          <Submit className="btn small">QR 발급</Submit>
        </form>
      )}

      {s.isAdmin && b.mandate_status === 'active' && (
        <details className="box" style={{ marginTop: 32 }}>
          <summary>의뢰 종료 처리 (운영 관리자)</summary>
          <form action={endMandate} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={b.id} />
            <p className="small">모든 모집건을 철회하고, 기존 QR 은 이 건물의 종료 안내로 연결됩니다(다른 건물로 연결되지 않음). 외부 광고 중지·인쇄물 회수 작업이 생성됩니다. SNS 광고는 각 플랫폼에서 직접 중지해야 합니다.</p>
            <label className="check"><input type="checkbox" name="keep_intro" defaultChecked={b.intro_allowed} /> 건물 소개 페이지 유지 권한이 있음 (없으면 비공개 전환)</label>
            <Submit className="btn danger small" confirm="의뢰 종료 처리를 진행할까요?">의뢰 종료</Submit>
          </form>
        </details>
      )}
    </>
  );
}

function SpaceFields({ x }: { x: Record<string, any> }) {
  return (
    <div className="form-grid three">
      <div><label className="f">층 표시*</label><input name="floor_label" type="text" defaultValue={x.floor_label ?? ''} placeholder="예: 2F, B1" required /></div>
      <div><label className="f">정렬 순서 (지하는 음수)</label><input name="floor_order" type="number" defaultValue={x.floor_order ?? ''} /></div>
      <div><label className="f">호실·공간명</label><input name="unit_name" type="text" defaultValue={x.unit_name ?? ''} /></div>
      <div><label className="f">전용면적 ㎡</label><input name="exclusive_area_m2" type="text" inputMode="decimal" defaultValue={x.exclusive_area_m2 ?? ''} /></div>
      <div><label className="f">계약면적 ㎡ (있는 경우)</label><input name="contract_area_m2" type="text" inputMode="decimal" defaultValue={x.contract_area_m2 ?? ''} /></div>
      <div><label className="f">방향 (주된 출입구 기준 등)</label><input name="direction" type="text" defaultValue={x.direction ?? ''} /></div>
      <div><label className="f">화장실</label><input name="restroom_note" type="text" defaultValue={x.restroom_note ?? ''} /></div>
      <div style={{ gridColumn: 'span 2' }}><label className="f">공간 사양</label><input name="spec_note" type="text" defaultValue={x.spec_note ?? ''} placeholder="예: 천장고 2.7m, 냉난방 개별" /></div>
    </div>
  );
}
