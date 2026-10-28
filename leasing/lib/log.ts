// 오류 로그에 연락처·문의 내용이 남지 않도록, 오류 객체의 코드와 메시지만 기록한다.
export function logError(where: string, e: unknown) {
  const err = e as { code?: string; message?: string; constraint?: string };
  const msg = String(err?.message ?? e).replace(/0\d{1,2}[- ]?\d{3,4}[- ]?\d{4}/g, '[전화번호]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[이메일]');
  console.error(JSON.stringify({ level: 'error', where, code: err?.code, constraint: err?.constraint, message: msg.slice(0, 300) }));
}

export function logInfo(where: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ level: 'info', where, ...data }));
}
