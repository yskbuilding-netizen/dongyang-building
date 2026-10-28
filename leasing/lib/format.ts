// 표시 규칙: 값이 없다고 0원으로 표시하지 않는다. 미입력·0원·없음·미확인을 구분한다.
export type AmountStatus = 'entered' | 'free' | 'unconfirmed' | 'unentered';
export type VatMode = 'separate' | 'included' | 'not_applicable' | 'unconfirmed';

export const PYEONG_M2 = 400 / 121; // 1평 = 3.3058㎡

export function krw(n: number): string {
  if (n === 0) return '0원';
  const eok = Math.floor(n / 100_000_000);
  const man = Math.floor((n % 100_000_000) / 10_000);
  const won = n % 10_000;
  const parts: string[] = [];
  if (eok) parts.push(`${eok.toLocaleString('ko-KR')}억`);
  if (man) parts.push(`${man.toLocaleString('ko-KR')}만`);
  if (won) parts.push(`${won.toLocaleString('ko-KR')}`);
  return `${parts.join(' ')}원`;
}

export function amount(status: AmountStatus, value: number | null, opts: { freeLabel?: string } = {}): string {
  switch (status) {
    case 'entered': return value === null ? '미입력' : krw(value);
    case 'free': return opts.freeLabel ?? '없음';
    case 'unconfirmed': return '확인 중';
    default: return '미입력';
  }
}

export function vat(mode: VatMode): string {
  return { separate: '부가세 별도', included: '부가세 포함', not_applicable: '부가세 해당 없음', unconfirmed: '부가세 확인 중' }[mode];
}

export function area(m2: number | null | undefined): string {
  if (m2 === null || m2 === undefined) return '미입력';
  return `${m2.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}㎡`;
}
export function pyeong(m2: number | null | undefined): string {
  if (m2 === null || m2 === undefined) return '';
  return `약 ${(m2 / PYEONG_M2).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}평`;
}

export function moveIn(kind: string, date: string | null): string {
  if (kind === 'immediate') return '즉시 입주 가능';
  if (kind === 'date' && date) return `${date.replaceAll('-', '.')} 이후`;
  if (kind === 'negotiable') return '협의';
  return '확인 중';
}

export function dateK(d: string | Date | null | undefined): string {
  if (!d) return '-';
  const x = typeof d === 'string' ? new Date(d.length === 10 ? `${d}T00:00:00+09:00` : d) : d;
  return x.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
}
export function dateTimeK(d: string | Date | null | undefined): string {
  if (!d) return '-';
  return new Date(d).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** 분모가 0 이면 '해당 없음' */
export function ratio(num: number, den: number, unit: 'percent' | 'krw' = 'percent'): string {
  if (!den) return '해당 없음';
  const v = num / den;
  return unit === 'percent' ? `${(v * 100).toFixed(1)}%` : krw(Math.round(v));
}
