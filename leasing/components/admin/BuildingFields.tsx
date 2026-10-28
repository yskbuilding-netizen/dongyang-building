import { SIDO } from '@/lib/labels';

type B = Partial<{
  name: string; address_display: string; region_sido: string; region_sigungu: string; region_dong: string | null; lat: number | null; lng: number | null;
  floors_above: number | null; floors_below: number | null; approval_date: string | null; approval_date_kind: string; register_use: string | null;
  structure: string | null; parking_count: number | null; parking_note: string | null; elevator_count: number | null; restroom_note: string | null;
  violation: string; relationship: string; features: string[]; transport_note: string | null; surroundings_note: string | null;
  naver_map_url: string | null; kakao_map_url: string | null; intro_allowed: boolean; seo_title: string | null; seo_description: string | null;
}>;

export function BuildingFields({ b = {}, disabled = false }: { b?: B; disabled?: boolean }) {
  const t = (k: keyof B) => (b[k] ?? '') as string;
  return (
    <fieldset disabled={disabled} style={{ border: 0, padding: 0 }} className="stack">
      <div className="form-grid two">
        <div><label className="f">건물명<span className="req">*</span></label><input name="name" type="text" defaultValue={t('name')} required maxLength={80} /></div>
        <div><label className="f">BSN 과의 관계<span className="req">*</span></label>
          <select name="relationship" defaultValue={b.relationship ?? 'brokerage'}>
            <option value="managed">BSN 관리 건물</option><option value="brokerage">임대 중개만</option><option value="managed_and_brokerage">관리 + 임대 중개</option>
          </select></div>
        <div style={{ gridColumn: '1 / -1' }}><label className="f">공개 주소<span className="req">*</span></label>
          <input name="address_display" type="text" defaultValue={t('address_display')} required maxLength={200} />
          <div className="hint">방문자에게 보이는 주소. 내부용 상세 주소는 아래 내부 정보에 따로 저장합니다.</div></div>
        <div><label className="f">시·도<span className="req">*</span></label>
          <input name="region_sido" list="sido" type="text" defaultValue={t('region_sido') || '서울특별시'} required />
          <datalist id="sido">{SIDO.map((x) => <option key={x} value={x} />)}</datalist></div>
        <div><label className="f">시·군·구<span className="req">*</span> (검색 지역)</label><input name="region_sigungu" type="text" defaultValue={t('region_sigungu')} required placeholder="예: 강남구" /></div>
        <div><label className="f">동</label><input name="region_dong" type="text" defaultValue={t('region_dong')} /></div>
        <div className="form-grid two">
          <div><label className="f">위도</label><input name="lat" type="text" inputMode="decimal" defaultValue={b.lat ?? ''} /></div>
          <div><label className="f">경도</label><input name="lng" type="text" inputMode="decimal" defaultValue={b.lng ?? ''} /></div>
        </div>
      </div>
      <div className="form-grid three">
        <div><label className="f">건축물대장상 용도</label><input name="register_use" type="text" defaultValue={t('register_use')} placeholder="예: 제2종 근린생활시설" /></div>
        <div><label className="f">지상 층수</label><input name="floors_above" type="number" min={0} defaultValue={b.floors_above ?? ''} /></div>
        <div><label className="f">지하 층수</label><input name="floors_below" type="number" min={0} defaultValue={b.floors_below ?? ''} /></div>
        <div><label className="f">날짜 구분</label>
          <select name="approval_date_kind" defaultValue={b.approval_date_kind ?? '사용승인일'}>
            <option>사용승인일</option><option>사용검사일</option><option>준공인가일</option>
          </select></div>
        <div><label className="f">해당 날짜</label><input name="approval_date" type="date" defaultValue={t('approval_date')} /></div>
        <div><label className="f">구조</label><input name="structure" type="text" defaultValue={t('structure')} /></div>
        <div><label className="f">주차대수 (없으면 0)</label><input name="parking_count" type="number" min={0} defaultValue={b.parking_count ?? ''} /></div>
        <div><label className="f">주차 설명</label><input name="parking_note" type="text" defaultValue={t('parking_note')} placeholder="예: 자주식 8대, 기계식" /></div>
        <div><label className="f">승강기 대수</label><input name="elevator_count" type="number" min={0} defaultValue={b.elevator_count ?? ''} /></div>
        <div><label className="f">화장실</label><input name="restroom_note" type="text" defaultValue={t('restroom_note')} placeholder="예: 층별 남녀 분리" /></div>
        <div><label className="f">위반건축물 여부</label>
          <select name="violation" defaultValue={b.violation ?? 'unconfirmed'}>
            <option value="unconfirmed">확인 전</option><option value="none">해당 없음 (건축물대장 확인)</option><option value="violation">위반건축물 해당</option>
          </select></div>
      </div>
      <div><label className="f">주요 특징 (쉼표 또는 줄바꿈 구분, 최대 12개)</label>
        <textarea name="features" defaultValue={(b.features ?? []).join('\n')} style={{ minHeight: 70 }} />
        <div className="hint">확인된 사실만 입력하세요. AI 생성 문구나 미확인 설명은 사용하지 않습니다.</div></div>
      <div className="form-grid two">
        <div><label className="f">교통 정보 (직원이 확인한 내용만)</label><textarea name="transport_note" defaultValue={t('transport_note')} style={{ minHeight: 70 }} />
          <div className="hint">도보 시간은 실제 측정한 경우에만, 직선거리로 표시하지 마세요.</div></div>
        <div><label className="f">주변 환경</label><textarea name="surroundings_note" defaultValue={t('surroundings_note')} style={{ minHeight: 70 }} /></div>
        <div><label className="f">네이버 지도 링크 (선택)</label><input name="naver_map_url" type="url" defaultValue={t('naver_map_url')} placeholder="https://map.naver.com/... (비우면 주소 검색)" /></div>
        <div><label className="f">카카오맵 링크 (선택)</label><input name="kakao_map_url" type="url" defaultValue={t('kakao_map_url')} placeholder="https://map.kakao.com/..." /></div>
        <div><label className="f">검색·공유 제목 (선택)</label><input name="seo_title" type="text" maxLength={70} defaultValue={t('seo_title')} /></div>
        <div><label className="f">검색·공유 설명 (선택, 가격 제외 권장)</label><input name="seo_description" type="text" maxLength={160} defaultValue={t('seo_description')} /></div>
      </div>
      <label className="check"><input type="checkbox" name="intro_allowed" defaultChecked={b.intro_allowed ?? false} />
        <span>공실이 없어도 건물 소개 페이지를 유지할 권한이 있음 (건물주 동의 확인)</span></label>
    </fieldset>
  );
}
