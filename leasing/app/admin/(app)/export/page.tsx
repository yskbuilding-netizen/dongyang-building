import { requireAdmin } from '@/lib/auth';
import { EXPORT_TABLES } from '@/lib/export-tables';

export const metadata = { title: '데이터 내보내기' };

export default async function Export() {
  await requireAdmin();
  return (
    <>
      <h1>데이터 내보내기</h1>
      <p className="small">운영 관리자(다중 인증 완료)만 내려받을 수 있으며, 내려받기 기록이 작업 목록(완료 처리된 기록)에 남습니다. 비밀번호 해시·MFA 비밀값·세션은 내보내지 않습니다. 전체 백업·이전은 docs/operations.md 의 pg_dump 절차를 사용하세요.</p>
      <div className="scroll-x"><table className="t"><thead><tr><th>테이블</th><th>설명</th><th>CSV</th><th>JSON</th></tr></thead>
        <tbody>{Object.entries(EXPORT_TABLES).map(([k, v]) => (
          <tr key={k}><td>{k}</td><td className="small">{v.label}{v.pii && <span className="badge bad">개인정보 포함</span>}</td>
            <td><a className="btn ghost small" href={`/admin/export/${k}?format=csv`}>CSV</a></td><td><a className="btn ghost small" href={`/admin/export/${k}?format=json`}>JSON</a></td></tr>))}</tbody></table></div>
    </>
  );
}
