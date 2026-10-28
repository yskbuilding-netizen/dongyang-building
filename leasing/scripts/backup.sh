#!/usr/bin/env bash
# DB(사용자 정의 형식 덤프) + 파일 저장소 백업. 소유자 계정 URL 필요.
#   DATABASE_URL_OWNER=... ./scripts/backup.sh ./backups
set -euo pipefail
OUT="${1:-./backups}"; STAMP="$(date +%Y%m%d-%H%M%S)"; mkdir -p "$OUT"
pg_dump --format=custom --no-owner --no-privileges --schema=bsn --file "$OUT/db-$STAMP.dump" "$DATABASE_URL_OWNER"
pg_dump --format=custom --no-owner --no-privileges --table=public.bsn_schema_migrations --file "$OUT/migrations-$STAMP.dump" "$DATABASE_URL_OWNER"
if [ "${STORAGE_DRIVER:-local}" = "local" ]; then
  tar -czf "$OUT/files-$STAMP.tar.gz" -C "${STORAGE_LOCAL_DIR:-./.storage}" .
else
  echo "S3 저장소: aws s3 sync s3://\$S3_BUCKET \"$OUT/files-$STAMP\" 로 별도 백업하세요 (docs/operations.md)."
fi
( cd "$OUT" && sha256sum *"$STAMP"* > "checksums-$STAMP.txt" )
echo "백업 완료: $OUT (*$STAMP*)"
