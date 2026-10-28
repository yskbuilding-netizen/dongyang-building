export function Flash({ sp }: { sp: { ok?: string; err?: string; denied?: string } }) {
  if (sp.err) return <p className="notice bad flash" role="alert">{sp.err}</p>;
  if (sp.ok) return <p className="notice ok flash" role="status">{sp.ok}</p>;
  if (sp.denied) return <p className="notice bad flash" role="alert">운영 관리자 권한이 필요한 화면입니다.</p>;
  return null;
}
