import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { dateK } from '@/lib/format';
import { TASK_KIND } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { completeTask } from '@/lib/actions/misc';

export const metadata = { title: '작업' };

export default async function Tasks({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const rows = await staffDb(s, (c) => many<{ id: number; kind: string; title: string; note: string | null; building_id: string | null; listing_id: string | null;
    campaign_id: string | null; qr_code: string | null; status: string; created_at: string; assignee: string | null }>(c,
    `select t.*, st.name as assignee from bsn.tasks t left join bsn.staff st on st.id = t.assigned_to
     where ${sp.all ? 'true' : "t.status = 'open'"} order by t.status, t.created_at desc limit 200`));
  return (
    <>
      <h1>작업</h1>
      <Flash sp={sp} />
      <p className="small muted">모집 종료·의뢰 종료 시 자동 생성됩니다. 사이트 상태를 바꿔도 SNS 광고와 현장 인쇄물은 자동으로 정리되지 않으므로 담당자가 직접 처리하고 완료 표시하세요.</p>
      <div className="tabs"><a href="/admin/tasks" className={sp.all ? '' : 'on'}>열린 작업</a><a href="/admin/tasks?all=1" className={sp.all ? 'on' : ''}>전체</a></div>
      <div className="stack">{rows.map((t) => (
        <div key={t.id} className="card card-body">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span><span className="badge">{TASK_KIND[t.kind]}</span> <b>{t.title}</b></span>
            <span className="tiny muted">{t.assignee ?? '담당 미지정'} · {dateK(t.created_at)} · {t.status === 'open' ? '열림' : t.status === 'done' ? '완료' : '취소'}</span>
          </div>
          {t.note && <p className="small" style={{ margin: '6px 0' }}>{t.note}</p>}
          <p className="tiny">{t.building_id && <a href={`/admin/buildings/${t.building_id}`}>{t.building_id}</a>} {t.listing_id && <a href={`/admin/listings/${t.listing_id}`}>{t.listing_id}</a>} {t.campaign_id && <a href="/admin/campaigns">{t.campaign_id}</a>} {t.qr_code}</p>
          {t.status === 'open' && (
            <form action={completeTask} className="row"><input type="hidden" name="id" value={t.id} />
              <input name="note" type="text" placeholder="처리 내용 (예: 인스타 광고 중지 완료)" style={{ maxWidth: 360 }} />
              <Submit className="btn small">완료</Submit><label className="check tiny"><input type="checkbox" name="cancel" /> 취소로 처리</label></form>)}
        </div>))}</div>
      {rows.length === 0 && <p className="muted">작업이 없습니다.</p>}
    </>
  );
}
