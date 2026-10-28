#!/usr/bin/env bash
# 빈 DB 로 복구: 역할(bsn_anon/bsn_staff) 생성 → 덤프 복원 → 권한·RLS 는 덤프에 포함되지 않으므로 마이그레이션의 권한 부분을 재적용
#   TARGET_URL=postgres://owner@host/newdb ./scripts/restore.sh backups/db-XXXX.dump backups/migrations-XXXX.dump [files.tar.gz] [storage_dir]
set -euo pipefail
DB_DUMP="$1"; MIG_DUMP="$2"; FILES="${3:-}"; STORE="${4:-./.storage-restored}"
psql "$TARGET_URL" -v ON_ERROR_STOP=1 -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='bsn_anon') then create role bsn_anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='bsn_staff') then create role bsn_staff nologin; end if; end \$\$;"
pg_restore --no-owner --dbname "$TARGET_URL" "$DB_DUMP"
pg_restore --no-owner --dbname "$TARGET_URL" "$MIG_DUMP"
psql "$TARGET_URL" -v ON_ERROR_STOP=1 -f db/grants.sql
if [ -n "$FILES" ]; then mkdir -p "$STORE" && tar -xzf "$FILES" -C "$STORE"; fi
echo "복구 완료. scripts/create-app-role.mjs 로 bsn_web 을 만들고(다른 서버라면) 검증 쿼리를 실행하세요."
