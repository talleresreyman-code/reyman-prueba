#!/bin/sh
# Prueba mensual de que la copia de seguridad se puede restaurar (la lanza cron el día 2 a las 4:23; la da de alta actualizar.sh).
# Ejecuta probar-copia.sh (restaura la última copia en una base aparte y la borra; la base buena no se toca) y deja el
# resultado en deploy/estado/prueba_copia.txt para que la app lo enseñe en Ajustes → Versión y avise si falla.
cd "$(dirname "$0")/.." || exit 1
E=deploy/estado
mkdir -p "$E"
if sh deploy/probar-copia.sh > "$E/prueba_copia.log" 2>&1; then R=ok; else R=error; fi
printf 'cuando=%s\nestado=%s\ndetalle=%s\n' "$(date -Iseconds)" "$R" "$(grep -E '^(✓|✗|→ Copia)' "$E/prueba_copia.log" | tr '\r\n' '  ' | cut -c1-300)" > "$E/prueba_copia.tmp"
mv "$E/prueba_copia.tmp" "$E/prueba_copia.txt"
chmod 666 "$E/prueba_copia.txt" "$E/prueba_copia.log"
