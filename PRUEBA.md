# App Reyman · PRUEBA

Copia separada de la App Reyman para probar la gestión tipo GemiCar (clientes, vehículos, OT, presupuestos, albaranes y facturas en consulta) con los datos de GemiCar.

**No toca nada de la App Reyman:** otra carpeta en el VPS (`/opt/reyman-prueba`), otro proyecto Docker (`reyman-prueba`), otra base de datos y otros volúmenes, otro puerto (3020) y otro dominio (`prueba.talleresreyman.es`). No está conectada a n8n: no envía WhatsApp, correos ni avisos. GemiCar solo se lee.

## 1. Instalar en el VPS (una vez, ~10 min)

```sh
cd /opt
git clone https://github.com/talleresreyman-code/reyman-prueba.git
cd reyman-prueba
sh deploy/instalar.sh
```

Al terminar muestra la **clave del importador**: guárdala (se usa en el paso 3).

## 2. Publicar `prueba.talleresreyman.es`

1. En el DNS del dominio, crea `prueba` (registro A) apuntando a la IP del VPS, igual que `app`.
2. En el Caddyfile que ya publica `app.talleresreyman.es`, añade:

```
prueba.talleresreyman.es {
    reverse_proxy reyman-prueba:3000
}
```

3. Recarga Caddy (`docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` en la carpeta de n8n, o reinicia su contenedor).
4. Abre `https://prueba.talleresreyman.es`, entra como José y elige tu PIN. La primera vez te pedirá la verificación en dos pasos.

## 3. Cargar los datos de GemiCar (en el portátil o en OFICINA2)

1. Copia `oficina2/importar_gemicar_prueba.ps1` a una carpeta del PC donde está la base de datos.
2. En esa carpeta crea `clave_prueba.txt` con la clave del importador (solo la clave, una línea).
3. Prueba con datos recientes (todos los clientes y vehículos; las últimas 300 OT y 200 documentos de cada tipo):

```
powershell -ExecutionPolicy Bypass -File .\importar_gemicar_prueba.ps1 -Prueba
```

4. Si sale bien, carga completa (unos minutos; ~620.000 filas):

```
powershell -ExecutionPolicy Bypass -File .\importar_gemicar_prueba.ps1
```

Por defecto lee `localhost\SQLEXPRESS` / `GEMICAR_LECTURA` (la copia restaurada en el portátil). Para otra base: `-Servidor OFICINA2\XXX -Base GemiCar1`. Se puede repetir cuando se quiera: actualiza lo que haya cambiado y no duplica.

## 4. Actualizar la App de prueba

```sh
/opt/reyman-prueba/deploy/actualizar.sh
```

## 5. Quitarla

```sh
cd /opt/reyman-prueba && docker compose down -v    # -v borra también su base de datos
```

y quita el bloque `prueba.talleresreyman.es` del Caddyfile.
