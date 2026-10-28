import type { PubListing, PubMedia, PubSpace } from '@/lib/public-data';
import { amount, area, dateK, moveIn, pyeong, vat } from '@/lib/format';
import { PERMIT, RECRUIT, SPACE_TYPE } from '@/lib/labels';
import { Gallery } from './Gallery';

export function listingLabel(l: Pick<PubListing, 'title' | 'floor_labels'>) {
  return l.title ? `${l.title} (${l.floor_labels})` : l.floor_labels;
}

export function priceSummary(l: PubListing) {
  return `보증금 ${amount(l.deposit_status, l.deposit_krw)} / 월 ${amount(l.rent_status, l.rent_krw)}`;
}

export function ListingCard({ l, spaces, media, focus }: { l: PubListing; spaces: PubSpace[]; media: PubMedia[]; focus: boolean }) {
  const photos = media.filter((m) => m.kind === 'photo');
  const plans = media.filter((m) => m.kind === 'floorplan' || m.kind === 'document');
  const videos = media.filter((m) => m.kind === 'video_link');
  const multi = spaces.length > 1;
  const canInquire = l.recruit_state === 'recruiting' || l.accept_inquiries_while_negotiating;
  return (
    <article id={l.id} className={`card lcard${focus ? ' focus' : ''}`} aria-labelledby={`${l.id}-t`}>
      <div className="card-body">
        <div className="head">
          <div>
            <h3 id={`${l.id}-t`} style={{ marginBottom: 2 }}>{listingLabel(l)}</h3>
            <div className="row small muted">
              <span>{SPACE_TYPE[l.space_type]}</span><span>·</span><span>{l.deal_type}</span>
              {multi && <span className="badge">{spaces.length}개 공간 일괄 임대</span>}
            </div>
          </div>
          <span className={`badge ${l.recruit_state === 'recruiting' ? 'dark' : 'warn'}`}>{RECRUIT[l.recruit_state]}</span>
        </div>
        {l.recruit_state === 'negotiating' && (
          <p className="notice warn small" style={{ marginTop: 10 }}>
            현재 다른 임차 희망자와 협의 중입니다. {canInquire ? '추가 문의는 접수하며, 협의 결과에 따라 임대가 어려울 수 있습니다.' : '추가 문의는 받지 않습니다.'}
          </p>
        )}

        <div className="price-grid">
          <div><span>보증금</span><b>{amount(l.deposit_status, l.deposit_krw)}</b></div>
          <div><span>월 임대료</span><b>{amount(l.rent_status, l.rent_krw)}</b><span>{vat(l.rent_vat)}</span></div>
          <div><span>관리비 (월)</span><b>{amount(l.mgmt_status, l.mgmt_krw)}</b>{l.mgmt_status === 'entered' && <span>{vat(l.mgmt_vat)}</span>}</div>
          <div><span>전용면적{multi ? ' 합계' : ''}</span><b>{area(l.exclusive_area_m2)}</b><span>{pyeong(l.exclusive_area_m2)} (참고)</span></div>
          {l.contract_area_m2 !== null && (
            <div><span>계약면적{multi ? ' 합계' : ''}</span><b>{area(l.contract_area_m2)}</b><span>{pyeong(l.contract_area_m2)} (참고)</span></div>
          )}
          <div><span>입주 가능</span><b style={{ fontSize: 15 }}>{moveIn(l.move_in_kind, l.move_in_date)}</b></div>
        </div>
        {l.price_negotiable && <p className="small muted">표시 금액 기준으로 조건 협의가 가능합니다.</p>}

        {(l.mgmt_basis || l.mgmt_included || l.mgmt_excluded) && (
          <dl className="kv small">
            {l.mgmt_basis && <><dt>관리비 산정</dt><dd>{l.mgmt_basis}</dd></>}
            {l.mgmt_included && <><dt>포함 항목</dt><dd>{l.mgmt_included}</dd></>}
            {l.mgmt_excluded && <><dt>별도 항목</dt><dd>{l.mgmt_excluded}</dd></>}
          </dl>
        )}

        {multi && (
          <div className="scroll-x" style={{ marginTop: 12 }}>
            <table className="t">
              <thead><tr><th>층·호실</th><th>전용면적</th><th>계약면적</th><th>방향</th></tr></thead>
              <tbody>
                {spaces.map((s) => (
                  <tr key={s.id}>
                    <td>{s.floor_label}{s.unit_name ? ` ${s.unit_name}` : ''}</td>
                    <td className="num">{area(s.exclusive_area_m2)}<br /><span className="tiny muted">{pyeong(s.exclusive_area_m2)}</span></td>
                    <td className="num">{s.contract_area_m2 !== null ? area(s.contract_area_m2) : '-'}</td>
                    <td>{s.direction ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!multi && spaces[0] && (spaces[0].direction || spaces[0].restroom_note || spaces[0].spec_note) && (
          <dl className="kv small" style={{ marginTop: 10 }}>
            {spaces[0].direction && <><dt>방향</dt><dd>{spaces[0].direction}</dd></>}
            {spaces[0].restroom_note && <><dt>화장실</dt><dd>{spaces[0].restroom_note}</dd></>}
            {spaces[0].spec_note && <><dt>공간 사양</dt><dd>{spaces[0].spec_note}</dd></>}
          </dl>
        )}

        {l.description && <p style={{ marginTop: 12, whiteSpace: 'pre-line' }}>{l.description}</p>}
        {l.allowed_use_note && (
          <p className="small" style={{ marginTop: 8 }}>
            <b>업종 참고:</b> {l.allowed_use_note}{' '}
            <span className="badge">{PERMIT[l.permit_check]}</span>
            {l.permit_check === 'unchecked' && <span className="tiny muted"> 실제 영업 가능 여부는 관할 기관 확인이 필요합니다.</span>}
            {l.permit_check_note && <span className="tiny muted"> {l.permit_check_note}</span>}
          </p>
        )}

        {photos.length > 0 && <><h4 className="small" style={{ margin: '14px 0 6px' }}>이 공간 사진</h4>
          <Gallery label={`${listingLabel(l)} 사진`} items={photos.map((m) => ({ id: m.id, src: `/media/${m.id}`, isSample: m.is_sample,
            caption: `${spaces.find((s) => s.id === m.space_id)?.floor_label ?? ''} ${m.caption ?? ''}${m.shot_date ? ` (${m.shot_date} 촬영)` : ''}`.trim() }))} /></>}
        {plans.length > 0 && <><h4 className="small" style={{ margin: '14px 0 6px' }}>도면</h4>
          <Gallery label={`${listingLabel(l)} 도면`} items={plans.filter((m) => m.mime?.startsWith('image/')).map((m) => ({ id: m.id, src: `/media/${m.id}`, isSample: m.is_sample,
            caption: `${spaces.find((s) => s.id === m.space_id)?.floor_label ?? ''} ${m.caption ?? '도면'}`.trim() }))} />
          {plans.filter((m) => m.mime === 'application/pdf').map((m) => (
            <p key={m.id} className="small"><a href={`/media/${m.id}`} target="_blank">{m.caption ?? '도면'} (PDF)</a></p>
          ))}</>}
        {videos.map((v) => (
          <p key={v.id} className="small"><a href={v.video_url!} target="_blank" rel="noopener">영상 보기: {v.caption ?? '공간 영상'}</a> <span className="tiny muted">(외부 사이트)</span></p>
        ))}

        <div className="row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
          <span className="tiny muted">조건 최종 확인 {dateK(l.last_verified_at)} · 모집번호 {l.id}</span>
          {canInquire
            ? <a className="btn small" href={`?listing=${l.id}#inquiry`}>이 공간 문의</a>
            : <span className="tiny muted">추가 문의 접수 중지</span>}
        </div>
      </div>
    </article>
  );
}
