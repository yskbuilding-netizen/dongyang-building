'use server';
import { bool, date, int, oneOf, runAction, str } from '@/lib/admin';
import { one } from '@/lib/db';
import { randomToken, sha256 } from '@/lib/crypto';
import { env } from '@/lib/env';
import { processNotifications } from '@/lib/notify';

// ─── 작업 ───
export async function completeTask(fd: FormData) {
  await runAction('/admin/tasks', async (c) => {
    const r = await c.query("update bsn.tasks set status = $2, done_at = now(), done_by = bsn.current_staff_id(), note = coalesce($3, note) where id = $1",
      [int(fd, 'id'), bool(fd, 'cancel') ? 'cancelled' : 'done', str(fd, 'note', 500)]);
    if (!r.rowCount) throw Object.assign(new Error('권한이 없습니다.'), { code: '42501' });
    return '작업을 처리했습니다.';
  });
}

// ─── 캠페인 ───
export async function saveCampaign(fd: FormData) {
  await runAction('/admin/campaigns', async (c) => {
    const id = str(fd, 'id');
    const vals = [str(fd, 'name', 100), str(fd, 'building_id'), str(fd, 'listing_id'), str(fd, 'utm_source', 40)?.toLowerCase(), str(fd, 'utm_medium', 40)?.toLowerCase(),
      str(fd, 'utm_campaign', 60), str(fd, 'utm_content', 60), bool(fd, 'is_external_ad'), bool(fd, 'active'), date(fd, 'starts_on'), date(fd, 'ends_on'),
      int(fd, 'budget_krw'), int(fd, 'spend_krw'), str(fd, 'note', 500)];
    if (!vals[0] || !vals[3] || !vals[4] || !vals[5]) throw Object.assign(new Error('이름, utm_source, utm_medium, utm_campaign 은 필수입니다.'), { code: 'P0001' });
    if (id) {
      await c.query(`update bsn.campaigns set name=$2, building_id=$3, listing_id=$4, utm_source=$5, utm_medium=$6, utm_campaign=$7, utm_content=$8,
        is_external_ad=$9, active=$10, starts_on=$11, ends_on=$12, budget_krw=$13, spend_krw=$14, note=$15 where id=$1`, [id, ...vals]);
      return `캠페인 ${id} 를 저장했습니다.`;
    }
    const r = await one<{ id: string }>(c, `insert into bsn.campaigns (name, building_id, listing_id, utm_source, utm_medium, utm_campaign, utm_content,
      is_external_ad, active, starts_on, ends_on, budget_krw, spend_krw, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, bsn.current_staff_id()) returning id`, vals);
    return `캠페인 ${r!.id} 를 만들었습니다.`;
  });
}

// ─── 직원 (운영 관리자) ───
export async function inviteStaff(fd: FormData) {
  const token = randomToken();
  await runAction('/admin/staff', async (c) => {
    const email = str(fd, 'email', 254)?.toLowerCase();
    const name = str(fd, 'name', 60);
    if (!email || !name) throw Object.assign(new Error('이메일과 이름은 필수입니다.'), { code: 'P0001' });
    await c.query('select bsn.admin_invite_staff($1, $2, $3, $4, $5, 7)', [email, name, oneOf(str(fd, 'role'), ['admin', 'agent'] as const, 'agent'),
      oneOf(str(fd, 'license'), ['broker_owner', 'broker_affiliated', 'assistant', 'none'] as const, 'none'), sha256(token)]);
    // 메일 발송은 미연동: 관리자가 링크를 직접 전달한다 (7일 유효, 1회용)
    return `초대 링크(7일 유효, 1회용): ${env.baseUrl}/admin/invite/${token} — 메일 발송은 연동되어 있지 않으니 직접 전달하세요.`;
  });
}

export async function updateStaff(fd: FormData) {
  await runAction('/admin/staff', async (c) => {
    await c.query('select bsn.admin_update_staff($1, $2, $3, $4)', [str(fd, 'id'), oneOf(str(fd, 'role'), ['admin', 'agent'] as const, 'agent'),
      oneOf(str(fd, 'license'), ['broker_owner', 'broker_affiliated', 'assistant', 'none'] as const, 'none'), str(fd, 'backup_staff_id')]);
    return '직원 정보를 저장했습니다.';
  });
}

export async function deactivateStaff(fd: FormData) {
  await runAction('/admin/staff', async (c) => {
    const r = await one<{ r: { buildings: number; inquiries: number } }>(c, 'select bsn.admin_deactivate_staff($1, $2, $3) as r',
      [str(fd, 'id'), oneOf(str(fd, 'status'), ['suspended', 'left'] as const, 'left'), str(fd, 'reassign_to')]);
    return `계정을 회수했습니다. 재배정: 건물 ${r!.r.buildings}건, 미처리 문의 ${r!.r.inquiries}건. 세션이 모두 종료되었습니다.`;
  });
}

export async function reactivateStaff(fd: FormData) {
  await runAction('/admin/staff', async (c) => { await c.query('select bsn.admin_reactivate_staff($1)', [str(fd, 'id')]); return '계정을 다시 활성화했습니다.'; });
}

export async function resetMfa(fd: FormData) {
  await runAction('/admin/staff', async (c) => { await c.query('select bsn.admin_reset_mfa($1)', [str(fd, 'id')]); return '다중 인증을 초기화했습니다. 다음 로그인 시 다시 등록합니다.'; });
}

export async function saveTeam(fd: FormData) {
  await runAction('/admin/staff', async (c) => {
    let team = await one<{ id: string }>(c, "select general_team_id as id from bsn.settings");
    if (!team?.id) {
      team = await one<{ id: string }>(c, "insert into bsn.teams (name) values ('일반 상담팀') on conflict (name) do update set name = excluded.name returning id");
      await c.query('update bsn.settings set general_team_id = $1', [team!.id]);
    }
    await c.query('delete from bsn.team_members where team_id = $1', [team!.id]);
    for (const sid of fd.getAll('member').map(String).filter(Boolean)) await c.query('insert into bsn.team_members (team_id, staff_id) values ($1, $2)', [team!.id, sid]);
    return '일반 상담 지정 팀을 저장했습니다.';
  });
}

// ─── 내 정보 ───
export async function updateMe(fd: FormData) {
  await runAction('/admin/me', async (c) => {
    await c.query('select bsn.staff_update_self($1, $2, $3)', [bool(fd, 'available'), str(fd, 'public_phone', 30), str(fd, 'backup_staff_id')]);
    return '저장했습니다.';
  });
}

// ─── 운영 설정 ───
export async function saveSettings(fd: FormData) {
  await runAction('/admin/settings', async (c) => {
    const ver = str(fd, 'privacy_consent_version', 40);
    if (!ver) throw Object.assign(new Error('동의 문구 버전은 필수입니다.'), { code: 'P0001' });
    const r = await c.query(`update bsn.settings set service_name=$1, brokerage_name=$2, brokerage_address=$3, brokerage_phone=$4, brokerage_reg_no=$5,
      brokerage_representative=$6, kakao_channel_url=$7, business_hours_note=$8, recheck_interval_days=$9, recheck_grace_days=$10, auto_hide_stale=$11,
      response_target_minutes=$12, inquiry_retention_days=$13, privacy_policy_confirmed=$14, privacy_consent_version=$15, privacy_controller_note=$16,
      privacy_processors_note=$17`,
      [str(fd, 'service_name', 40) ?? 'BSN 임대', str(fd, 'brokerage_name', 100), str(fd, 'brokerage_address', 200), str(fd, 'brokerage_phone', 30),
       str(fd, 'brokerage_reg_no', 40), str(fd, 'brokerage_representative', 40), str(fd, 'kakao_channel_url', 300), str(fd, 'business_hours_note', 200),
       int(fd, 'recheck_interval_days') ?? 7, int(fd, 'recheck_grace_days') ?? 3, bool(fd, 'auto_hide_stale'), int(fd, 'response_target_minutes') ?? 30,
       int(fd, 'inquiry_retention_days'), bool(fd, 'privacy_policy_confirmed'), ver, str(fd, 'privacy_controller_note', 500), str(fd, 'privacy_processors_note', 2000)]);
    if (!r.rowCount) throw Object.assign(new Error('운영 관리자만 설정을 바꿀 수 있습니다.'), { code: '42501' });
    return '운영 설정을 저장했습니다.';
  });
}

// ─── 건물주 보고 메모 ───
export async function saveReportNotes(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  const from = date(fd, 'from')!, to = date(fd, 'to')!;
  await runAction(`/admin/reports/${bid}?from=${from}&to=${to}`, async (c) => {
    await c.query(`insert into bsn.owner_report_notes (building_id, period_from, period_to, promotion_activities, repeated_questions, next_actions, updated_by)
      values ($1,$2,$3,$4,$5,$6, bsn.current_staff_id()) on conflict (building_id, period_from, period_to) do update set
      promotion_activities = excluded.promotion_activities, repeated_questions = excluded.repeated_questions, next_actions = excluded.next_actions,
      updated_by = excluded.updated_by, updated_at = now()`,
      [bid, from, to, str(fd, 'promotion_activities'), str(fd, 'repeated_questions'), str(fd, 'next_actions')]);
    return '보고서 메모를 저장했습니다.';
  });
}

// ─── 알림 재시도 ───
export async function retryNotification(fd: FormData) {
  await runAction('/admin/notifications', async (c) => {
    await c.query('select bsn.retry_notification($1)', [int(fd, 'id')]);
    return '재시도 대기열에 넣었습니다. "지금 발송"을 누르거나 주기 작업에서 발송됩니다.';
  });
}

export async function runNotificationsNow() {
  await runAction('/admin/notifications', async () => {
    const r = await processNotifications(50);
    return `발송 시도: 성공 ${r.sent}건, 실패 ${r.failed}건`;
  });
}
