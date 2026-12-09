#!/bin/sh
# Vigilante de actualizaciones de la App Reyman. Lo lanza cron cada minuto (lo da de alta actualizar.sh).
#  1) Cada 5 minutos (o cuando la app lo pide) mira en GitHub si hay versión nueva y lo deja en deploy/estado/disponible.txt
#  2) Cada minuto deja la lista de copias de seguridad en deploy/estado/copias.txt (para Ajustes → Versión)
#  3) Si un administrador ha pulsado «Actualizar» en la app (deploy/estado/pedido), ejecuta actualizar.sh y guarda el resultado.
#  4) Si ha pedido «Volver a una copia anterior» (deploy/estado/restaurar), ejecuta restaurar.sh con esa copia.
# La app solo puede dejar esos avisos en la carpeta deploy/estado: no ejecuta nada en el servidor por sí misma.
# Todo va dentro de una función para que sh lea el script entero antes de empezar (actualizar.sh y restaurar.sh cambian este fichero).
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH
E=deploy/estado

linea() { tr '\r\n' '  ' | sed 's/ *$//' | cut -c1-200; }

comprobar() {
  git fetch --quiet origin main 2>"$E/.fetch_err" || { echo "error=$(linea < "$E/.fetch_err")" > "$E/disponible.tmp"; echo "cuando=$(date -Iseconds)" >> "$E/disponible.tmp"; mv "$E/disponible.tmp" "$E/disponible.txt"; chmod 666 "$E/disponible.txt"; return; }
  {
    echo "cuando=$(date -Iseconds)"
    echo "commit=$(git rev-parse --short origin/main)"
    echo "fecha=$(git log -1 --format=%cI origin/main)"
    echo "mensaje=$(git log -1 --format=%s origin/main | linea)"
    git log --format='cambio=%h|%cI|%s' HEAD..origin/main 2>/dev/null | head -30
    # rama «probado»: la mueve GitHub (.github/workflows/pruebas.yml) cuando esa versión pasa todas las pruebas
    if git fetch --quiet origin +refs/heads/probado:refs/remotes/origin/probado 2>/dev/null; then
      if git merge-base --is-ancestor origin/main origin/probado; then echo "pruebas=ok"; else echo "pruebas=pendiente"; fi
    fi
  } > "$E/disponible.tmp"
  mv "$E/disponible.tmp" "$E/disponible.txt"
  chmod 666 "$E/disponible.txt"
}

# copia=<nombre>|<carpeta>|<bytes>|<fecha>|<versión>|<mensaje de esa versión>
listar_copias() {
  {
    echo "cuando=$(date -Iseconds)"
    ls -1t backups/antes-de-actualizar/reyman-*.dump backups/antes-de-restaurar/reyman-*.dump 2>/dev/null | head -20 | while read -r F; do
      N=$(basename "$F")
      C=$(echo "$N" | sed -n 's/^reyman-[0-9_-]*-de-\([0-9a-f]\{7,40\}\)-.*/\1/p')
      echo "copia=$N|$(basename "$(dirname "$F")")|$(stat -c %s "$F")|$(date -r "$F" -Iseconds)|$C|$(git log -1 --format=%s "$C" 2>/dev/null | linea)"
    done
  } > "$E/copias.tmp"
  mv "$E/copias.tmp" "$E/copias.txt"
  chmod 666 "$E/copias.txt"
}

# $1 = acción (actualizar / restaurar), $2 = quién, $3 = copia, $4 = commit de antes, el resto = orden a ejecutar
ejecutar() {
  ACCION=$1 QUIEN=$2 COPIA=$3 DE=$4; shift 4
  INICIO=$(date -Iseconds)
  printf 'accion=%s\nestado=actualizando\ninicio=%s\nquien=%s\nde=%s\ncopia=%s\n' "$ACCION" "$INICIO" "$QUIEN" "$DE" "$COPIA" > "$E/resultado.txt"
  chmod 666 "$E/resultado.txt"
  if "$@" > "$E/ultima.log" 2>&1; then R=ok; else R=error; fi
  printf 'accion=%s\nestado=%s\ninicio=%s\nfin=%s\nquien=%s\nde=%s\na=%s\ncopia=%s\n' "$ACCION" "$R" "$INICIO" "$(date -Iseconds)" "$QUIEN" "$DE" "$(git rev-parse --short HEAD)" "$COPIA" > "$E/resultado.tmp"
  mv "$E/resultado.tmp" "$E/resultado.txt"
  chmod 666 "$E/resultado.txt" "$E/ultima.log"
}

principal() {
  cd "$(dirname "$0")/.." || exit 1
  mkdir -p "$E" && chmod 777 "$E"
  exec 9>"$E/.lock"
  flock -n 9 || exit 0

  MIN=$(date +%M | sed 's/^0//')
  if [ -f "$E/comprobar" ] || [ ! -f "$E/disponible.txt" ] || [ $((MIN % 5)) -eq 0 ]; then
    rm -f "$E/comprobar"
    comprobar
  fi
  listar_copias

  if [ -f "$E/restaurar" ]; then
    COPIA=$(sed -n 's/^copia=//p' "$E/restaurar" | head -1 | tr -cd 'A-Za-z0-9_.-')
    QUIEN=$(sed -n 's/^quien=//p' "$E/restaurar" | head -1 | linea)
    rm -f "$E/restaurar" "$E/pedido"
    ejecutar restaurar "$QUIEN" "$COPIA" "$(git rev-parse --short HEAD)" sh deploy/restaurar.sh "$COPIA"
    listar_copias
    comprobar
  elif [ -f "$E/pedido" ]; then
    QUIEN=$(linea < "$E/pedido")
    rm -f "$E/pedido"
    ejecutar actualizar "$QUIEN" "" "$(git rev-parse --short HEAD)" sh deploy/actualizar.sh
    listar_copias
    comprobar
  fi
}

principal "$@"
