# BSN 임대 (BSN Leasing)

BSN이 관리하거나 중개하는 건물의 **건물별 전용 임대 페이지**와 **전체 임대 목록**을 하나의 서비스·하나의 DB로 운영합니다.
직원은 관리자 화면에서 건물, 공간, 모집건, 사진, QR, 문의를 직접 관리합니다.
서비스 이름("BSN 임대")은 작업용 명칭이며 운영 설정에서 바꿀 수 있습니다. 로고는 `components/Brand.tsx` 한 곳에서 교체합니다.

> 저장소 루트의 `index.html`(동양빌딩 매입제안서)은 이 서비스와 별개의 기존 파일이며 수정하지 않았습니다.

## 빠른 시작 (로컬)

```bash
cd leasing
npm ci
cp .env.example .env.local        # 값 채우기 (APP_ENV=development, 로컬 PostgreSQL 주소 등)
npm run db:migrate                # 스키마·RLS·트리거·함수 적용 (소유자 계정)
node scripts/create-app-role.mjs  # 앱 전용 로그인 역할 bsn_web 생성
npm run db:seed:sample            # (선택) 검수용 샘플 — 출력되는 샘플 계정·TOTP 키 확인
npm run build && npm start        # http://localhost:3000/lease
```

최초 운영 관리자는 다음 명령으로 초대 링크를 받습니다. 이후 직원은 관리자 화면 > 직원·권한에서 초대합니다.
`npm run admin:invite -- admin@회사도메인 이름`

## 주요 주소

| 경로 | 내용 |
|---|---|
| `/lease` | 전체 임대 목록·필터 |
| `/buildings/BSN-001` | 건물별 전용 페이지 (고정 ID, 이름·주소가 바뀌어도 유지) |
| `/buildings/BSN-001?listing=L-001` | 특정 모집 공간 공유 |
| `/q/Q-001` | 고정 QR 주소 → 등록된 건물 페이지로 307 |
| `/inquiry` | 일반 조건 상담 |
| `/privacy` | 개인정보 처리 안내 |
| `/admin` | 직원 관리자 (초대 기반 로그인, 운영 관리자 MFA 필수) |

## 명령

| 명령 | 설명 |
|---|---|
| `npm run typecheck` | TypeScript 검사 |
| `npm test` | DB 통합 테스트 33개 (권한·RLS, 겹치는 공간 계약, 검색 정확성, 문의 접수·배정). `bsn_test` DB를 초기화함 |
| `npm run test:e2e` | 브라우저 E2E 12개 (운영 빌드 서버를 테스트 DB로 띄워 실행). 먼저 `npm run build` 필요 |
| `scripts/backup.sh` / `scripts/restore.sh` | DB·파일 백업과 복구 |

## 문서

- [docs/architecture.md](docs/architecture.md): 구조, 화면, 데이터 모델, 권한, 상태 전환, 문의 흐름
- [docs/operations.md](docs/operations.md): 검수/운영 환경, 배포, 계정, 백업·복구, 내보내기, 검색 등록
- [docs/admin-guide.md](docs/admin-guide.md): 직원용 관리자 사용법
- [docs/legal-checklist.md](docs/legal-checklist.md): 표시·광고 및 개인정보 확인 항목
- [docs/materials-needed.md](docs/materials-needed.md): BSN이 준비할 자료
- [docs/costs.md](docs/costs.md): 비용 항목과 유료 전환 조건
- [docs/verification.md](docs/verification.md): 실제 검증 결과, 미연결·미완료 항목
