import { requireAdmin, staffDb } from '@/lib/auth';
import { one } from '@/lib/db';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { saveSettings } from '@/lib/actions/misc';

export const metadata = { title: '운영 설정' };

export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireAdmin();
  const st = (await staffDb(s, (c) => one<any>(c, 'select * from bsn.settings')))!;
  const t = (k: string) => st[k] ?? '';
  return (
    <>
      <h1>운영 설정</h1>
      <Flash sp={sp} />
      <form action={saveSettings} className="stack">
        <fieldset><legend>서비스</legend>
          <div className="form-grid two">
            <div><label className="f">서비스 이름 (임시 명칭, 교체 가능)</label><input name="service_name" type="text" defaultValue={t('service_name')} /></div>
            <div><label className="f">상담 운영시간 안내</label><input name="business_hours_note" type="text" defaultValue={t('business_hours_note')} placeholder="예: 평일 09:00–18:00" /></div>
            <div><label className="f">카카오 상담 채널 URL (실제 운영 중일 때만)</label><input name="kakao_channel_url" type="url" defaultValue={t('kakao_channel_url')} placeholder="https://pf.kakao.com/..." /></div>
          </div>
        </fieldset>
        <fieldset><legend>중개사무소 표시 정보 (법정 표시 사항 — 실제 등록 정보로 입력)</legend>
          <div className="form-grid two">
            <div><label className="f">중개사무소 명칭</label><input name="brokerage_name" type="text" defaultValue={t('brokerage_name')} /></div>
            <div><label className="f">등록번호</label><input name="brokerage_reg_no" type="text" defaultValue={t('brokerage_reg_no')} /></div>
            <div><label className="f">소재지</label><input name="brokerage_address" type="text" defaultValue={t('brokerage_address')} /></div>
            <div><label className="f">연락처 (대표전화)</label><input name="brokerage_phone" type="tel" defaultValue={t('brokerage_phone')} /></div>
            <div><label className="f">개업공인중개사 성명 (법인은 대표자)</label><input name="brokerage_representative" type="text" defaultValue={t('brokerage_representative')} /></div>
          </div>
          <p className="tiny muted">운영 환경에서는 이 항목이 모두 입력되어야 모집건을 공개할 수 있습니다.</p>
        </fieldset>
        <fieldset><legend>정보 최신성</legend>
          <div className="form-grid three">
            <div><label className="f">재확인 주기 (일)</label><input name="recheck_interval_days" type="number" min={1} max={90} defaultValue={st.recheck_interval_days} /><div className="hint">파일럿 권장: 7일 (주 1회)</div></div>
            <div><label className="f">재확인 허용 기간 (일)</label><input name="recheck_grace_days" type="number" min={0} max={60} defaultValue={st.recheck_grace_days} /><div className="hint">예정일 + 허용 기간이 지나면 노출 보류</div></div>
            <div><label className="f">첫 응답 내부 목표 (분)</label><input name="response_target_minutes" type="number" min={1} defaultValue={st.response_target_minutes} /><div className="hint">고객에게 보장하는 문구로 사용하지 않음</div></div>
          </div>
          <label className="check"><input type="checkbox" name="auto_hide_stale" defaultChecked={st.auto_hide_stale} /> 허용 기간이 지난 모집건은 재확인 전까지 공개 목록에서 자동 보류</label>
          <p className="tiny muted">주기 변경은 이후 확인 기록부터 적용됩니다.</p>
        </fieldset>
        <fieldset><legend>개인정보 (BSN 확정 필요)</legend>
          <div className="form-grid two">
            <div><label className="f">문의 개인정보 보유기간 (상담 종료 후 일수)</label><input name="inquiry_retention_days" type="number" min={1} defaultValue={st.inquiry_retention_days ?? ''} />
              <div className="hint">비워두면 자동 익명화가 동작하지 않습니다. BSN 정책으로 확정 후 입력하세요.</div></div>
            <div><label className="f">동의 문구 버전</label><input name="privacy_consent_version" type="text" defaultValue={t('privacy_consent_version')} />
              <div className="hint">문구를 바꾸면 버전을 올리세요. 이전 버전 폼의 제출은 거부됩니다.</div></div>
            <div><label className="f">처리 주체 안내</label><textarea name="privacy_controller_note" defaultValue={t('privacy_controller_note')} /></div>
            <div><label className="f">처리 위탁·국외 이전 안내</label><textarea name="privacy_processors_note" defaultValue={t('privacy_processors_note')} placeholder="예: 호스팅 ○○(미국), DB ○○(서울 리전) ..." /></div>
          </div>
          <label className="check"><input type="checkbox" name="privacy_policy_confirmed" defaultChecked={st.privacy_policy_confirmed} /> BSN 이 개인정보 안내·동의 문구를 확정함 (검수용 표시 제거)</label>
        </fieldset>
        <Submit>설정 저장</Submit>
      </form>
    </>
  );
}
