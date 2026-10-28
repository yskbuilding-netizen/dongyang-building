import 'server-only';
import crypto from 'node:crypto';
import { signFormIssue } from './crypto';

/** 문의 폼 렌더링마다 발급: 중복 제출 방지 키 + 발급 시각 서명 */
export function newFormTokens() {
  return { idempotencyKey: crypto.randomUUID(), formIssued: signFormIssue(Date.now()) };
}

export function retentionText(days: number | null): string {
  return days ? `상담 종료 후 ${days}일 (이후 개인정보 삭제·익명화)` : '[BSN 확정 필요] — 보유기간이 확정되기 전 검수용 안내입니다';
}
