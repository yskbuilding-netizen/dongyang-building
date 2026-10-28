import { krw } from '@/lib/format';

const OPTIONS = [
  ['entered', '금액 입력 (0원 포함)'],
  ['free', '없음·무료'],
  ['unconfirmed', '미확인'],
  ['unentered', '미입력'],
] as const;

export function AmountInput({ name, label, status, value, allowFree = false }:
  { name: string; label: string; status: string; value: number | null; allowFree?: boolean }) {
  return (
    <div>
      <label className="f" htmlFor={`${name}_krw`}>{label} (원)</label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select name={`${name}_status`} defaultValue={status} aria-label={`${label} 상태`} style={{ maxWidth: 170 }}>
          {OPTIONS.filter(([k]) => allowFree || k !== 'free').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input id={`${name}_krw`} name={`${name}_krw`} type="text" inputMode="numeric" defaultValue={value ?? ''} placeholder="원 단위 숫자" />
      </div>
      <div className="hint">{status === 'entered' && value !== null ? `현재: ${krw(value)}` : '값이 없을 때 0을 넣지 마세요. 상태로 구분합니다.'}</div>
    </div>
  );
}
