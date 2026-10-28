import type { Metadata } from 'next';
import { connection } from 'next/server';
import { parseFilters, searchListings } from '@/lib/search';
import { env } from '@/lib/env';
import { amount, area, moveIn, pyeong } from '@/lib/format';
import { RECRUIT, RELATIONSHIP, SPACE_TYPE } from '@/lib/labels';
import { listingLabel } from '@/components/ListingCard';

export const metadata: Metadata = {
  title: '전체 임대 공간',
  description: 'BSN 이 현재 임대 모집 중인 건물과 공간을 지역·유형·면적·보증금·월세·입주 시점으로 검색합니다.',
  alternates: { canonical: '/lease' },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LeasePage({ searchParams }: Props) {
  await connection();
  const sp = await searchParams;
  const f = parseFilters(sp);
  const r = await searchListings(f);
  const v = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined)) ?? '';
  const filtered = Object.values(f).some((x) => x !== undefined);

  return (
    <main className="wrap" style={{ paddingTop: 20 }}>
      <h1>BSN 임대 공간 찾기</h1>
      <p className="muted small">현재 공개 모집 중인 공간만 표시됩니다. 모든 조건은 같은 임대 모집건 기준으로 적용됩니다.</p>

      <form method="get" action="/lease" className="card card-body filters" role="search" aria-label="임대 공간 검색 조건">
        <div>
          <label className="f" htmlFor="f-region">지역</label>
          <select id="f-region" name="region" defaultValue={v('region')}>
            <option value="">전체</option>
            {r.regions.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
        <div>
          <label className="f" htmlFor="f-type">공간 유형</label>
          <select id="f-type" name="type" defaultValue={v('type')}>
            <option value="">전체</option>
            {Object.entries(SPACE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="f" htmlFor="f-amin">전용 최소(㎡)</label>
          <input id="f-amin" name="amin" type="number" inputMode="decimal" min={0} defaultValue={v('amin')} />
        </div>
        <div>
          <label className="f" htmlFor="f-amax">전용 최대(㎡)</label>
          <input id="f-amax" name="amax" type="number" inputMode="decimal" min={0} defaultValue={v('amax')} />
        </div>
        <div>
          <label className="f" htmlFor="f-dmax">보증금 최대(만원)</label>
          <input id="f-dmax" name="dmax" type="number" inputMode="numeric" min={0} defaultValue={v('dmax')} />
        </div>
        <div>
          <label className="f" htmlFor="f-rmax">월세 최대(만원)</label>
          <input id="f-rmax" name="rmax" type="number" inputMode="numeric" min={0} defaultValue={v('rmax')} />
        </div>
        <div>
          <label className="f" htmlFor="f-move">입주 시점</label>
          <select id="f-move" name="move" defaultValue={v('move')}>
            <option value="">전체</option>
            <option value="now">즉시 입주</option>
            {[1, 3, 6].map((m) => {
              const d = new Date(); d.setMonth(d.getMonth() + m);
              const iso = d.toISOString().slice(0, 10);
              return <option key={m} value={iso}>{m}개월 이내 ({iso})</option>;
            })}
            {v('move') && !['now', ''].includes(v('move')) && ![1, 3, 6].some((m) => { const d = new Date(); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10) === v('move'); })
              && <option value={v('move')}>{v('move')} 까지</option>}
          </select>
        </div>
        <div className="actions">
          <button className="btn" type="submit">검색</button>
          {filtered && <a className="btn ghost" href="/lease">초기화</a>}
        </div>
      </form>

      <p className="result-count" aria-live="polite">
        건물 <b>{r.counts.buildings}</b>곳 · 임대 모집건 <b>{r.counts.listings}</b>건 · 물리적 공간 <b>{r.counts.spaces}</b>개
        <span className="tiny muted"> (통임대·개별 임대가 같은 공간을 포함하면 공간은 한 번만 집계)</span>
      </p>

      {r.groups.length === 0 ? (
        <div className="notice">
          <p><b>조건에 맞는 공개 모집 공간이 없습니다.</b></p>
          <p className="small">조건을 넓히거나, 원하시는 조건을 남겨주시면 공개 전 공간이나 새로 나오는 공간을 담당자가 안내해 드립니다.</p>
          <div className="row">
            {filtered && <a className="btn secondary" href="/lease">필터 초기화</a>}
            <a className="btn" href="/inquiry">일반 조건 상담 신청</a>
          </div>
        </div>
      ) : (
        <div className="stack">
          {r.groups.map(({ building: b, matches, liveListingCount, cover }) => (
            <article key={b.id} className="card bcard" aria-labelledby={`b-${b.id}`}>
              <a className="cover" href={`/buildings/${b.id}`} tabIndex={-1} aria-hidden="true">
                {cover ? <img src={`/media/${cover}`} alt="" loading="lazy" /> : <span className="noimg">사진 준비 중</span>}
              </a>
              <div className="card-body">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="small muted">{b.region_sido} {b.region_sigungu}{b.region_dong ? ` ${b.region_dong}` : ''}</span>
                  <span className="row" style={{ gap: 4 }}>
                    {b.is_sample && <span className="badge warn">샘플</span>}
                    <span className="badge">{RELATIONSHIP[b.relationship]}</span>
                  </span>
                </div>
                <h2 id={`b-${b.id}`} style={{ marginTop: 4, fontSize: 19 }}><a href={`/buildings/${b.id}`}>{b.name}</a></h2>
                <p className="small muted" style={{ marginBottom: 6 }}>{b.address_display}</p>
                <p className="small">
                  모집 중 {liveListingCount}건{filtered && ` · 조건에 맞는 모집 ${matches.length}건`}
                </p>
                {b.features.length > 0 && <ul className="chips" style={{ marginBottom: 8 }}>{b.features.slice(0, 4).map((x) => <li key={x}>{x}</li>)}</ul>}
                <div>
                  {matches.map((l) => (
                    <a key={l.id} className="mrow" href={`/buildings/${b.id}?listing=${l.id}#${l.id}`}>
                      <span>
                        <b>{listingLabel(l)}</b>{' '}
                        {l.recruit_state !== 'recruiting' && <span className="badge warn">{RECRUIT[l.recruit_state]}</span>}
                        <br />
                        <span className="small muted">
                          {SPACE_TYPE[l.space_type]} · 전용 {area(l.exclusive_area_m2)} ({pyeong(l.exclusive_area_m2)}) · {moveIn(l.move_in_kind, l.move_in_date)}
                        </span>
                      </span>
                      <span className="price small">
                        보증금 {amount(l.deposit_status, l.deposit_krw)}<br />월 {amount(l.rent_status, l.rent_krw)}
                        {l.mgmt_status === 'entered' && <><br /><span className="muted" style={{ fontWeight: 400 }}>관리비 {amount(l.mgmt_status, l.mgmt_krw)}</span></>}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {!env.isProduction && <p className="tiny muted" style={{ marginTop: 24 }}>전체 지도 검색은 후속 기능입니다. 각 건물 페이지에서 네이버·카카오 지도로 위치를 확인할 수 있습니다.</p>}
    </main>
  );
}
