# 운영 문서: 환경, 배포, 계정, 백업, 이전

## 1. 검수 환경과 운영 환경 분리

| 항목 | 검수 (staging) | 운영 (production) |
|---|---|---|
| `APP_ENV` | `staging` | `production` |
| DB | 별도 DB (샘플 데이터 허용) | 별도 DB (샘플 금지: `seed-sample` 실행 거부) |
| `APP_SECRET`, `CRON_SECRET`, DB 비밀번호 | 환경마다 다른 값 | 환경마다 다른 값 |
| 저장소 버킷 | 별도 버킷 | 별도 버킷 |
| 검색 | robots 전체 차단 + `X-Robots-Tag: noindex` + 상단 배너 | sitemap 공개, `/admin`·`/api`·`/q` 차단 |
| 중개사무소 표시 정보 | 미입력 시 경고 | 미입력 시 모집건 공개 차단 |
| 알림 | `log` 권장 (실제 직원에게 발송 안 함) | `webhook` (BSN 지시 후 연결) |

검색 제외는 접근 통제를 대신하지 않습니다. 검수 환경을 외부에 열어야 한다면 호스팅의 비밀번호 보호(예: Vercel Deployment Protection)를 함께 쓰세요.

## 2. 데이터베이스 준비

PostgreSQL 15 이상을 쓰고, 서울 리전을 권장합니다. 사용 가능한 호스트는 Supabase, Neon, AWS RDS, 자체 서버입니다.

```bash
# 1) 소유자 계정(CREATEROLE 권한)으로 마이그레이션 — 역할 bsn_anon / bsn_staff 생성 포함
DATABASE_URL_OWNER=postgres://owner:...@host:5432/db npm run db:migrate
# 2) 앱 전용 로그인 역할 bsn_web 생성 (APP_DB_PASSWORD 사용)
DATABASE_URL_OWNER=... APP_DB_PASSWORD=... node scripts/create-app-role.mjs
# 3) 최초 운영 관리자 초대 링크
DATABASE_URL_OWNER=... PUBLIC_BASE_URL=https://... npm run admin:invite -- admin@bsn.co.kr 홍길동
```

- **Supabase:** 소유자는 `postgres` 계정입니다. 앱의 `DATABASE_URL`에는 Supavisor **세션 모드** 또는 직접 연결을 씁니다.
  트랜잭션 모드 풀러에서도 `SET LOCAL`은 트랜잭션 범위라 동작하지만, 실제 환경에서 꼭 확인하세요.
  Data API(PostgREST)는 `bsn` 스키마를 노출하지 않으므로 끄거나 그대로 둬도 됩니다. anon/service_role 키는 이 앱에서 쓰지 않습니다.
- 마이그레이션은 `db/migrations/*.sql`을 이름 순서로 한 번씩 적용하고, 적용 기록은 `public.bsn_schema_migrations`에 남습니다. 이미 적용한 파일은 수정하지 말고, 새 번호 파일을 추가하세요.

## 3. 배포 (Vercel 기준)

1. BSN 회사 계정으로 Vercel 팀을 만들고 GitHub 저장소를 연결합니다. Root Directory는 `leasing`입니다.
2. Environment Variables를 Production과 Preview(검수)로 나눠 `.env.example`의 값을 입력합니다. `DATABASE_URL_OWNER`는 런타임에 넣지 않는 것을 권장합니다. 마이그레이션은 CI나 로컬에서 실행하세요.
3. `STORAGE_DRIVER=s3`로 두고, S3 호환 비공개 버킷 정보를 입력합니다. Vercel 서버리스에서는 local 저장소가 유지되지 않습니다.
4. `vercel.json`의 Cron이 10분마다 `/api/cron`을 호출해 알림 재시도와 익명화를 처리합니다. 실행 주기는 Vercel 플랜마다 제한이 다르니 확인하세요.
5. BSN 도메인을 연결합니다. `PUBLIC_BASE_URL`을 그 도메인으로 바꾸고 다시 배포합니다. QR에 들어가는 주소이므로, 인쇄 전에 확정해야 합니다.
6. 배포 후 6장 "운영 확인 체크"를 수행합니다.

Node 서버(Docker, EC2 등)에 배포할 때는 `npm ci && npm run build && npm start`를 실행하고, 앞단에 HTTPS 프록시를 둡니다.
local 저장소를 쓰려면 영구 디스크를 연결해야 합니다. `/api/cron`은 시스템 cron에서 `curl -H "Authorization: Bearer $CRON_SECRET"`로 호출합니다.

## 4. 계정과 권한 관리

- 계정은 초대로만 만듭니다. 관리자 화면 > 직원·권한 > 초대 링크를 만들면 7일 동안 1회 쓸 수 있습니다. 메일 발송은 연동되어 있지 않으니 링크를 직접 전달하세요.
- 운영 관리자는 TOTP 다중 인증이 필수입니다. 담당 직원은 선택이며, 한 번 등록하면 매 로그인마다 요구합니다.
- 광고에 이름을 표시하려면 자격을 개업·소속공인중개사로 지정해야 합니다. 중개보조원은 공개 페이지에 이름이 나오지 않습니다.
- 퇴사나 휴직 시에는 **계정 회수**를 실행합니다. 세션이 모두 종료되고, 담당 건물·미처리 문의·열린 작업이 지정한 직원에게 재배정됩니다. 이 과정은 `staff_account_events`에 기록됩니다.
- 휴가 중에는 내 정보 > "문의 배정 가능"을 해제합니다. 그 기간의 새 문의는 대체 담당자에게 배정됩니다.
- MFA 기기를 잃어버렸다면 다른 운영 관리자가 MFA를 초기화합니다. 운영 관리자는 최소 2명을 권장합니다.

## 5. 데이터 내보내기와 이전

- 관리자 화면 > 데이터 내보내기에서 테이블별 CSV(엑셀 호환, BOM 포함, 수식 주입 방지)와 JSON을 받을 수 있습니다.
  비밀번호 해시, MFA 비밀값, 세션은 제외됩니다. 내보낸 기록은 작업 목록에 남습니다.
- 다른 환경으로 옮길 때는 아래 백업 파일을 복구한 뒤 `create-app-role.mjs`를 실행하고 `.env`를 새 환경에 맞게 설정합니다.
  `APP_SECRET`을 바꾸면 기존 MFA 등록과 전화번호 중복 확인 해시가 무효가 되므로 같은 값을 옮기세요.
- 코드, DB, 파일 원본, 도메인, 호스팅, 분석 계정은 모두 BSN 회사 계정이 소유하도록 만드세요. 개인 계정으로 만든 리소스는 인수인계 전에 이전해야 합니다.

## 6. 백업과 복구

### 백업 대상
| 대상 | 방법 | 비고 |
|---|---|---|
| DB | `scripts/backup.sh` (pg_dump custom 형식, `bsn` 스키마 + 마이그레이션 기록) | 권한(GRANT)은 덤프에 넣지 않고, 복구 때 `db/grants.sql`로 다시 적용 |
| 파일 (local) | 같은 스크립트가 tar.gz로 묶음 | 원본(`originals/`)과 공개본(`public/`) 모두 포함 |
| 파일 (S3) | `aws s3 sync s3://버킷 ./backup-files` 또는 버킷 버전 관리·교차 리전 복제 | 호스팅 DB 백업에는 **파일이 포함되지 않음** |

호스팅 업체가 제공하는 DB 백업이 실제로 무엇을 포함하는지 확인하세요.
- **Supabase:** 공식 문서상 일일 백업에는 DB만 들어가고 Storage 객체는 들어가지 않습니다. PITR은 유료 애드온입니다. 계약 전에 현재 문서로 다시 확인하세요.
- **Neon·RDS:** 각각의 보존 기간과 PITR 조건을 확인하세요.

자체 pg_dump 백업은 업체와 관계없이 BSN이 직접 보관하는 사본입니다. 주 1회 이상 받고, 별도 계정의 저장소에 보관하세요.

### 복구 절차 (검증 완료, verification.md 참고)
```bash
createdb newdb                                    # 빈 DB
TARGET_URL=postgres://owner@host/newdb ./scripts/restore.sh backups/db-*.dump backups/migrations-*.dump backups/files-*.tar.gz ./.storage
DATABASE_URL_OWNER=postgres://owner@host/newdb APP_DB_PASSWORD=... node scripts/create-app-role.mjs   # 다른 서버라면
```
복구가 끝나면 건물·모집건·미디어·문의·변경 이력 건수가 원본과 같은지, 공개 목록 건수와 RLS 활성 여부, 그리고 비로그인 역할로 `inquiries`를 조회하면 거부되는지 확인합니다.
분기마다 한 번은 검수 DB에 실제로 복구해 보는 연습을 권장합니다.

## 7. 운영 확인 체크 (배포마다)

1. `/lease`와 건물 페이지를 휴대전화로 열어 사진, 조건표, 도면 확대, 문의 폼을 확인합니다.
2. 검수용 번호로 문의를 넣어 접수번호를 확인합니다. 관리자 접수함에 들어왔는지, 알림이 발송됐는지(알림 발송 화면) 확인합니다.
3. QR을 실제 인쇄 크기로 출력해 휴대전화 카메라로 찍어 봅니다. 권장 크기는 한 변 3cm 이상이고, 현수막은 읽는 거리의 1/10 이상입니다.
4. 카카오톡과 SNS에 링크를 붙여 공유 미리보기를 확인합니다. 미리보기 서버가 접근할 수 있는 공개 도메인이어야 합니다.
5. 모집건 조건을 하나 수정한 뒤, 1분 안에 목록과 상세에 반영되는지 확인합니다.
6. `/api/cron`을 비밀값 없이 호출하면 401이 나와야 합니다.

## 8. 검색 등록 (운영 도메인 확정 후)

- **Google Search Console:** 도메인 속성을 추가하고 DNS TXT로 인증한 뒤 `https://도메인/sitemap.xml`을 제출합니다. URL 검사로 건물 페이지의 canonical이 맞는지 확인합니다.
- **네이버 서치어드바이저:** 사이트를 등록하고 HTML 태그나 파일로 소유를 확인합니다. 태그 방식이라면 `app/layout.tsx`의 `metadata.verification.other`에 넣습니다. 요청 > 사이트맵 제출에서 sitemap.xml을 제출하고, robots.txt 검사도 실행합니다.
- 샘플 건물(`is_sample`)은 noindex로 표시되고 sitemap에서도 빠집니다. 상위 노출은 보장할 수 없습니다.

## 9. 문제 대응

- **문의 알림이 오지 않을 때:** 관리자 > 알림 발송에서 실패 사유를 확인하고 재시도합니다. 문의 자체는 접수함에 남아 있습니다.
- **잘못 공개했을 때:** 모집건 > 비공개 전환(담당자도 가능)으로 바로 내리고, 변경 이력에서 무엇이 바뀌었는지 확인합니다.
- **로그 확인:** 오류 로그는 JSON 한 줄 형식이며, 전화번호와 이메일 패턴은 가린 상태로 남습니다. 문의 입력값은 로그에 기록하지 않습니다.
