import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { loadBuildingPage, type PubMedia } from '@/lib/public-data';
import { withAnon } from '@/lib/db';
import { classifyUA } from '@/lib/ua';
import { env } from '@/lib/env';
import { dateK } from '@/lib/format';
import { MEDIA_CATEGORY, RELATIONSHIP, VIOLATION } from '@/lib/labels';
import { newFormTokens, retentionText } from '@/lib/form-token';
import { ListingCard, listingLabel } from '@/components/ListingCard';
import { InquiryForm } from '@/components/InquiryForm';
import { ContactBar, KakaoLink, PhoneLink } from '@/components/ContactBar';
import { CopyButton } from '@/components/CopyButton';
import { Gallery } from '@/components/Gallery';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ listing?: string }> };

const validId = (id: string) => /^BSN-\d{3,}$/.test(id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!validId(id)) return { title: '건물을 찾을 수 없습니다' };
  const page = await loadBuildingPage(id, null);
  const canonical = `${env.baseUrl}/buildings/${id}`;
  if (page.kind !== 'page') return { title: '임대 안내 종료', robots: { index: false }, alternates: { canonical } };
  const b = page.building;
  const cover = page.media.find((m) => m.kind === 'photo' && !m.space_id);
  const title = b.seo_title ?? `${b.name} 임대 안내`;
  // 가격은 자주 바뀌므로 공유 미리보기 문구·이미지에 넣지 않는다
  const description = b.seo_description ??
    `${b.region_sigungu} ${b.name} · ${b.live_listing_count ? `현재 모집 ${b.live_listing_count}건` : '건물 소개'} · BSN 임대`;
  return {
    title, description,
    alternates: { canonical },
    robots: b.is_sample ? { index: false, follow: false } : undefined,
    openGraph: {
      title, description, url: canonical, type: 'website', locale: 'ko_KR',
      images: cover ? [{ url: `/media/${cover.id}`, alt: `${b.name} 건물 사진` }] : [{ url: '/og-default.png', width: 1200, height: 630, alt: 'BSN 임대' }],
    },
  };
}

function mediaItems(list: PubMedia[]) {
  return list.filter((m) => m.kind === 'photo').map((m) => ({
    id: m.id, src: `/media/${m.id}`, isSample: m.is_sample,
    caption: `${MEDIA_CATEGORY[m.category] ?? ''}${m.caption ? ` · ${m.caption}` : ''}${m.shot_date ? ` (${m.shot_date} 촬영)` : ''}`,
  }));
}

export default async function BuildingPage({ params, searchParams }: Props) {
  await connection();
  const { id } = await params;
  const { listing: listingParam } = await searchParams;
  if (!validId(id)) notFound();
  const listingId = listingParam && /^L-\d+$/.test(listingParam) ? listingParam : null;
  const page = await loadBuildingPage(id, listingId);
  if (page.kind === 'missing') notFound();

  // 공유 미리보기(메신저·SNS) 요청은 방문과 구분해 기록
  const ua = classifyUA((await headers()).get('user-agent'));
  if (ua.isPreview) {
    await withAnon((c) => c.query("insert into bsn.page_events (kind, path, building_id, is_bot) values ('preview_fetch', $1, $2, true)",
      [`/buildings/${id}`, id])).catch(() => {});
  }

  const s = page.settings;
  const phone = page.kind === 'page' ? page.building.public_agent?.phone ?? s.brokerage_phone : s.brokerage_phone;
  const req = page.requestedListing;
  const ended = req && !req.is_live;

  if (page.kind === 'ended') {
    return (
      <main className="wrap" style={{ padding: '32px 16px' }}>
        <h1>임대 안내가 종료되었습니다</h1>
        <p className="notice">
          {page.mandateEnded ? '이 건물의 BSN 임대 안내 서비스가 종료되었습니다.' : '이 건물에는 현재 공개 중인 임대 공간이 없습니다.'}
          {ended && req.floor_labels && <> ({req.floor_labels} 모집은 종료되었습니다.)</>}
        </p>
        <p>다른 조건의 공간을 찾고 계시다면 전체 목록을 확인하거나 상담을 요청해 주세요.</p>
        <div className="row">
          <a className="btn" href="/lease">다른 공간 찾아보기</a>
          <a className="btn secondary" href="/inquiry">조건 상담 신청</a>
          {s.brokerage_phone && <PhoneLink phone={s.brokerage_phone} />}
        </div>
      </main>
    );
  }

  const { building: b, listings, spaces, links, media } = page;
  const spaceOf = (lid: string) => links.filter((x) => x.listing_id === lid).map((x) => spaces.find((sp) => sp.id === x.space_id)!).filter(Boolean)
    .sort((a, c) => a.floor_order - c.floor_order);
  const buildingMedia = media.filter((m) => !m.space_id);
  const cover = buildingMedia.find((m) => m.kind === 'photo');
  const floors = [...new Set(listings.flatMap((l) => spaceOf(l.id).map((x) => x.floor_label)))];
  const tokens = newFormTokens();
  const mapQuery = encodeURIComponent(b.address_display);
  const naver = b.naver_map_url ?? `https://map.naver.com/p/search/${mapQuery}`;
  const kakao = b.kakao_map_url ?? (b.lat && b.lng
    ? `https://map.kakao.com/link/map/${encodeURIComponent(b.name)},${b.lat},${b.lng}` : `https://map.kakao.com/link/search/${mapQuery}`);
  const selected = listingId && listings.some((l) => l.id === listingId) ? listingId : undefined;

  return (
    <div className="has-contact-bar">
      <main className="wrap">
        {b.is_sample && (
          <p className="sample-banner" style={{ marginTop: 16 }} role="note">
            <b>검수용 샘플</b> — 실제 매물이 아닙니다. 주소·조건·사진은 화면 검수를 위한 가상 데이터입니다.
          </p>
        )}
        {ended && (
          <div className="notice bad" style={{ marginTop: 16 }} role="status">
            <b>{req.floor_labels ? `${req.floor_labels} 모집은 종료되었습니다.` : '요청하신 모집은 종료되었습니다.'}</b>
            <p className="small" style={{ margin: '4px 0 0' }}>
              {listings.length ? '같은 건물의 다른 모집 공간은 아래에서 확인하실 수 있습니다.' : '현재 이 건물에 모집 중인 공간은 없습니다.'}
            </p>
          </div>
        )}

        <section className="hero" aria-labelledby="bname">
          <div className="hero-photo">
            {cover ? <img src={`/media/${cover.id}`} alt={`${b.name} ${MEDIA_CATEGORY[cover.category] ?? ''} 사진`} />
              : <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>등록된 공개 사진이 없습니다</div>}
          </div>
          <div>
            <div className="row" style={{ marginBottom: 6 }}>
              <span className="badge dark">{RELATIONSHIP[b.relationship]}</span>
              {b.is_sample && <span className="badge warn">샘플</span>}
            </div>
            <h1 id="bname">{b.name}</h1>
            <p className="row" style={{ gap: 6 }}>
              <span>{b.address_display}</span>
              <CopyButton text={b.address_display} label="주소 복사" />
            </p>
            <div className="facts">
              <div><b>{b.live_listing_count}</b><span>모집 중 임대건</span></div>
              <div><b>{b.live_space_count}</b><span>임대 가능 공간</span></div>
              <div><b style={{ fontSize: 15 }}>{b.last_verified_at ? dateK(b.last_verified_at) : '-'}</b><span>조건 최종 확인</span></div>
            </div>
            {floors.length > 0 && <p className="small"><b>임대 가능 층·호실</b> {floors.join(', ')}</p>}
            {b.features.length > 0 && <ul className="chips" aria-label="주요 특징">{b.features.map((f) => <li key={f}>{f}</li>)}</ul>}
            <div className="row" style={{ marginTop: 14 }}>
              {phone && <PhoneLink phone={phone} buildingId={b.id} />}
              {s.kakao_channel_url && <KakaoLink url={s.kakao_channel_url} buildingId={b.id} />}
              <a className="btn" href="#inquiry">상담 신청</a>
            </div>
            {b.public_agent && <p className="small muted" style={{ marginTop: 8 }}>담당 {b.public_agent.name}</p>}
          </div>
        </section>

        <section aria-labelledby="sec-listings">
          <h2 id="sec-listings">임대 공간과 조건</h2>
          {listings.length === 0 ? (
            <p className="notice">현재 모집 중인 공간이 없습니다. 공실이 생기면 이 페이지에 안내됩니다.</p>
          ) : (
            <div className="stack">
              {listings.map((l) => {
                const sp = spaceOf(l.id);
                const ids = new Set(sp.map((x) => x.id));
                return <ListingCard key={l.id} l={l} spaces={sp} media={media.filter((m) => m.space_id && ids.has(m.space_id))} focus={l.id === selected} />;
              })}
            </div>
          )}
          {listings.some((l) => spaceOf(l.id).length > 1) && listings.length > 1 && (
            <p className="tiny muted" style={{ marginTop: 8 }}>※ 일괄 임대와 개별 임대가 같은 공간을 포함해 함께 안내될 수 있습니다. 공간 수는 중복 없이 집계했습니다.</p>
          )}
        </section>

        {buildingMedia.some((m) => m.kind === 'photo') && (
          <section aria-labelledby="sec-photos">
            <h2 id="sec-photos">건물 사진</h2>
            <Gallery label="건물 사진" items={mediaItems(buildingMedia)} />
            {buildingMedia.filter((m) => m.kind === 'video_link').map((v) => (
              <p key={v.id} className="small"><a href={v.video_url!} target="_blank" rel="noopener">영상 보기: {v.caption ?? '건물 영상'}</a></p>
            ))}
          </section>
        )}

        <section aria-labelledby="sec-info">
          <h2 id="sec-info">건물 정보</h2>
          <dl className="kv">
            <dt>건축물대장상 용도</dt><dd>{b.register_use ?? '확인 중'}</dd>
            <dt>규모</dt><dd>{b.floors_above !== null ? `지상 ${b.floors_above}층` : '확인 중'}{b.floors_below ? ` / 지하 ${b.floors_below}층` : ''}</dd>
            <dt>{b.approval_date_kind}</dt><dd>{b.approval_date ? dateK(b.approval_date) : '확인 중'}</dd>
            {b.structure && <><dt>구조</dt><dd>{b.structure}</dd></>}
            <dt>주차</dt><dd>{b.parking_count !== null ? `${b.parking_count}대` : '확인 중'}{b.parking_note ? ` · ${b.parking_note}` : ''}</dd>
            <dt>승강기</dt><dd>{b.elevator_count !== null ? `${b.elevator_count}대` : '확인 중'}</dd>
            <dt>화장실</dt><dd>{b.restroom_note ?? '공간별 안내 참고'}</dd>
            <dt>위반건축물</dt><dd>{VIOLATION[b.violation]}</dd>
          </dl>
        </section>

        <section aria-labelledby="sec-loc">
          <h2 id="sec-loc">위치</h2>
          <p className="row" style={{ gap: 6 }}>{b.address_display} <CopyButton text={b.address_display} label="주소 복사" /></p>
          <div className="row">
            <a className="btn secondary small" href={naver} target="_blank" rel="noopener">네이버 지도에서 열기</a>
            <a className="btn secondary small" href={kakao} target="_blank" rel="noopener">카카오맵에서 열기</a>
          </div>
          {b.transport_note && <p style={{ marginTop: 12 }}><b>교통</b> {b.transport_note} <span className="tiny muted">(BSN 직원 확인 정보)</span></p>}
          {b.surroundings_note && <p><b>주변 환경</b> {b.surroundings_note}</p>}
        </section>

        <section id="inquiry" aria-labelledby="sec-inq" style={{ scrollMarginTop: 70 }}>
          <h2 id="sec-inq">문의 · 방문 상담</h2>
          <p className="small muted">회원가입 없이 문의할 수 있습니다. 사진과 조건 확인에는 연락처가 필요하지 않습니다.</p>
          {listings.length === 0 && !b.intro_allowed ? null : (
            <div className="card"><div className="card-body">
              <InquiryForm kind={selected ? 'listing' : 'building'} buildingId={b.id} listingId={selected}
                listingOptions={listings.filter((l) => l.recruit_state === 'recruiting' || l.accept_inquiries_while_negotiating)
                  .map((l) => ({ id: l.id, label: listingLabel(l) }))}
                consentVersion={s.privacy_consent_version} {...tokens} retentionText={retentionText(s.inquiry_retention_days)}
                policyConfirmed={s.privacy_policy_confirmed} allowVisit />
            </div></div>
          )}
        </section>

        <section aria-labelledby="sec-more" style={{ marginTop: 32 }}>
          <h2 id="sec-more" className="small" style={{ fontSize: 16 }}>다른 조건의 공간 찾아보기</h2>
          <p className="small">BSN 이 안내하는 다른 건물의 임대 공간도 확인할 수 있습니다. <a href="/lease">전체 임대 목록 보기</a></p>
        </section>
      </main>
      <ContactBar phone={phone} kakaoUrl={s.kakao_channel_url} buildingId={b.id} />
    </div>
  );
}
