#!/bin/sh
# Respaldo de Calibre: volcado de PostgreSQL + copia comprimida de los archivos de evidencia.
# Lo ejecuta el servicio «backup» cada BACKUP_INTERVAL_HOURS. Respaldo inmediato a mano:
#   docker compose -f docker-compose.prod.yml exec backup sh /deploy/backup.sh once
set -eu

DEST=/respaldos
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
INTERVAL_H="${BACKUP_INTERVAL_HOURS:-24}"

run_backup() {
  stamp=$(date +%Y%m%d-%H%M%S)
  mkdir -p "$DEST/db" "$DEST/archivos"

  # 1) Base de datos (formato custom: comprimido y restaurable con pg_restore)
  PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$DEST/db/.calibre-$stamp.tmp"
  mv "$DEST/db/.calibre-$stamp.tmp" "$DEST/db/calibre-$stamp.dump"

  # 2) Archivos de evidencia
  tar -czf "$DEST/archivos/.archivos-$stamp.tmp" -C /archivos .
  mv "$DEST/archivos/.archivos-$stamp.tmp" "$DEST/archivos/archivos-$stamp.tar.gz"

  # 3) Retención: solo respaldos propios (calibre-*.dump / archivos-*.tar.gz) más antiguos que KEEP_DAYS
  find "$DEST/db" -maxdepth 1 -type f -name 'calibre-*.dump' -mtime +"$KEEP_DAYS" -exec rm -f {} \;
  find "$DEST/archivos" -maxdepth 1 -type f -name 'archivos-*.tar.gz' -mtime +"$KEEP_DAYS" -exec rm -f {} \;

  echo "[backup] $(date -Iseconds) OK · db/calibre-$stamp.dump · archivos/archivos-$stamp.tar.gz"
}

if [ "${1:-loop}" = "once" ]; then
  run_backup
  exit 0
fi

echo "[backup] cada ${INTERVAL_H} h · conserva ${KEEP_DAYS} días · destino $DEST"
until PGPASSWORD="$POSTGRES_PASSWORD" pg_isready -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do sleep 3; done
while true; do
  run_backup || echo "[backup] $(date -Iseconds) ERROR: revisa los logs del servicio backup"
  sleep $((INTERVAL_H * 3600))
done
