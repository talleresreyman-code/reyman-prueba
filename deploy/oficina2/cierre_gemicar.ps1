# cierre_gemicar.ps1 - Talleres Reyman - 25/11/2026
# CIERRE DE GEMICAR (el ultimo dia, cuando ya no se va a facturar ni tocar nada mas en GemiCar).
# SOLO LECTURA de GemiCar (unicamente SELECT y una copia de seguridad COPY_ONLY, que no cambia nada).
#
# Hace, en este orden:
#   1. Volcado COMPLETO a la app de clientes, vehiculos, OT (todas), trabajos, lineas, articulos, compras, pagos y cobros
#      (lanza maestros_app.ps1 -Completo, que ya esta en esta carpeta).
#   2. Historico de FACTURAS DE VENTA (todas, cabecera y lineas) a la app, solo para consultar.
#   3. Copia de seguridad completa de la base de GemiCar en C:\GemiCar_Cierre (guardala tambien en OneDrive o en un USB).
#   4. Resumen con lo que hay en GemiCar, para comparar con la app.
#
# Uso (PowerShell en OFICINA2, en la carpeta de los scripts, la misma de maestros_app.ps1):
#   .\cierre_gemicar.ps1 -Prueba          -> no envia nada: cuenta filas de cada cosa
#   .\cierre_gemicar.ps1                  -> hace el cierre completo (tarda: 20-60 minutos)
#   .\cierre_gemicar.ps1 -SoloFacturas    -> solo el paso 2 (si fallo y hay que repetirlo)
#   .\cierre_gemicar.ps1 -DesactivarTareas -> al final de todo: desactiva las tareas programadas «GemiCar - ...»
param([switch]$Prueba, [switch]$SoloFacturas, [switch]$DesactivarTareas)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $dir 'cierre_gemicar.log'
function Log($t) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $t; Add-Content -Path $log -Value $l -Encoding UTF8; Write-Host $t }

if ($DesactivarTareas) {
  foreach ($t in @(Get-ScheduledTask | Where-Object { $_.TaskName -like 'GemiCar*' })) { Disable-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath | Out-Null; Log "Tarea desactivada: $($t.TaskName)" }
  return
}

# La direccion y la clave de envio son las de maestros_app.ps1 (no se copian aqui)
$maestros = Join-Path $dir 'maestros_app.ps1'
if (-not (Test-Path $maestros)) { Log 'ERROR: falta maestros_app.ps1 en esta carpeta'; exit 1 }
$src = Get-Content $maestros -Raw
$URL = ([regex]::Match($src, "\`$URL\s*=\s*'([^']+)'")).Groups[1].Value
$CLAVE = ([regex]::Match($src, "\`$CLAVE\s*=\s*'([^']+)'")).Groups[1].Value
if (-not $URL -or -not $CLAVE) { Log 'ERROR: no encuentro la direccion o la clave en maestros_app.ps1'; exit 1 }
$LOTE = 3000

Log '================ CIERRE DE GEMICAR ================'
# ---------- 1. Volcado completo ----------
if (-not $SoloFacturas) {
  if ($Prueba) { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $maestros -Prueba -Completo }
  else {
    Log 'Paso 1: volcado completo (maestros_app.ps1 -Completo)...'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $maestros -Completo
    if ($LASTEXITCODE -ne 0) { Log 'ERROR en el volcado completo: mira maestros_app.log. No sigas: avisa.'; exit 1 }
    Log 'Paso 1 correcto.'
  }
}

# ---------- Conexion (solo lectura) ----------
$c = $null; $bd = ''
foreach ($srv in @('localhost', 'localhost\SQLEXPRESS', '.\SQLEXPRESS')) {
  if ($c) { continue }
  try { $x = New-Object System.Data.SqlClient.SqlConnection("Server=$srv;Database=GemiCar1;Integrated Security=True;Connect Timeout=5"); $x.Open(); $c = $x; $bd = "$srv/GemiCar1"; $servidor = $srv } catch { }
}
if (-not $c) { Log 'ERROR: no se pudo conectar a GemiCar1'; exit 1 }
function Consulta($sql) { $cmd = $c.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 1800; $t = New-Object System.Data.DataTable; $t.Load($cmd.ExecuteReader()); return ,$t }
function Celda($v) {
  if ($v -is [System.DBNull] -or $v -eq $null) { return '' }
  if ($v -is [byte[]]) { return '' }
  if ($v -is [datetime]) { return $v.ToString('yyyy-MM-dd HH:mm:ss') }
  if ($v -is [decimal] -or $v -is [double] -or $v -is [single]) { return $v.ToString([System.Globalization.CultureInfo]::InvariantCulture) }
  if ($v -is [bool]) { if ($v) { return '1' } else { return '0' } }
  return (([string]$v) -replace '[\r\n]+', ' / ' -replace ';', ',').Trim()
}
function Enviar($tipo, $t, $grupo) {
  $cols = @($t.Columns | Where-Object { $_.DataType -ne [byte[]] } | ForEach-Object { $_.ColumnName })
  $filas = @($t.Rows); $lotes = New-Object System.Collections.Generic.List[object]; $cur = New-Object System.Collections.Generic.List[object]
  foreach ($r in $filas) {
    if ($cur.Count -ge $LOTE -and (-not $grupo -or [string]$r[$grupo] -ne [string]$cur[$cur.Count - 1][$grupo])) { $lotes.Add($cur); $cur = New-Object System.Collections.Generic.List[object] }
    $cur.Add($r)
  }
  if ($cur.Count) { $lotes.Add($cur) }
  $nuevos = 0; $act = 0; $n = 0
  foreach ($l in $lotes) {
    $n++
    if ($Prueba) { continue }
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine($cols -join ';')
    foreach ($r in $l) { [void]$sb.AppendLine((($cols | ForEach-Object { Celda $r[$_] }) -join ';')) }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($sb.ToString())
    $ok = $false
    for ($i = 1; $i -le 3 -and -not $ok; $i++) {
      try {
        $resp = Invoke-RestMethod -Uri ($URL + 'maestro_' + $tipo + '.csv') -Method Post -Headers @{ 'x-reyman-clave' = $CLAVE } -ContentType 'text/csv; charset=utf-8' -Body $bytes -TimeoutSec 900
        if ($resp.ok -and $resp.app -and $resp.app.ok) { $ok = $true; $nuevos += [int]$resp.app.nuevos; $act += [int]$resp.app.actualizados }
        else { Log ("  {0} lote {1}: respuesta con error: {2}" -f $tipo, $n, ($resp | ConvertTo-Json -Compress -Depth 4)); Start-Sleep -Seconds 10 }
      } catch { Log ("  {0} lote {1} intento {2}: {3}" -f $tipo, $n, $i, $_.Exception.Message); Start-Sleep -Seconds 15 }
    }
    if (-not $ok) { throw "No se pudo enviar $tipo (lote $n de $($lotes.Count))" }
  }
  Log ("{0,-22} {1,7} filas en {2} lotes  nuevos {3}  actualizados {4}" -f $tipo, $filas.Count, $lotes.Count, $nuevos, $act)
}

try {
  # ---------- 2. Facturas de venta (todas) ----------
  Log 'Paso 2: historico de facturas de venta...'
  Enviar 'facturas_venta' (Consulta 'SELECT f.*, cl.CIF FROM Facturas f LEFT JOIN Clientes cl ON cl.idCliente = f.idCliente ORDER BY f.IdFactura') $null
  Enviar 'facturas_venta_lineas' (Consulta 'SELECT l.* FROM LFacturas l ORDER BY l.idFactura, l.idLinea') 'idFactura'
  Log 'Paso 2 correcto.'

  if (-not $SoloFacturas -and -not $Prueba) {
    # ---------- 3. Copia de seguridad completa ----------
    $destino = 'C:\GemiCar_Cierre'
    if (-not (Test-Path $destino)) { New-Item -ItemType Directory -Path $destino | Out-Null }
    $bak = Join-Path $destino ('GemiCar1_cierre_' + (Get-Date -Format 'yyyyMMdd_HHmm') + '.bak')
    Log "Paso 3: copia de seguridad en $bak ..."
    try {
      $cmd = $c.CreateCommand(); $cmd.CommandTimeout = 3600
      $cmd.CommandText = "BACKUP DATABASE [GemiCar1] TO DISK = N'$bak' WITH COPY_ONLY, INIT, NAME = N'Cierre GemiCar'"
      [void]$cmd.ExecuteNonQuery()
      Log ("Paso 3 correcto: {0:N0} MB. Copia ese archivo a OneDrive y a un USB." -f ((Get-Item $bak).Length / 1MB))
    } catch { Log ('AVISO: no se pudo hacer la copia desde el script (' + $_.Exception.Message + '). Hazla desde GemiCar o con SQL Server Management Studio antes de apagar.') }
  }

  # ---------- 4. Resumen ----------
  Log 'Paso 4: lo que hay en GemiCar (para comparar con la app):'
  foreach ($q in @(@('Clientes', 'SELECT COUNT(*) FROM Clientes'), @('Vehiculos', 'SELECT COUNT(*) FROM Vehiculos'), @('OT (todas)', 'SELECT COUNT(*) FROM OT'),
                   @('OT abiertas', 'SELECT COUNT(*) FROM OT WHERE Estado = 0'), @('Facturas de venta', 'SELECT COUNT(*) FROM Facturas'), @('Lineas de factura', 'SELECT COUNT(*) FROM LFacturas'),
                   @('Ultima factura', "SELECT TOP 1 RTRIM(ISNULL(Serie,'')) + ' ' + CONVERT(varchar(20), NumFactura) + ' del ' + CONVERT(varchar(10), FechaFactura, 103) FROM Facturas ORDER BY FechaFactura DESC, IdFactura DESC"),
                   @('Ultima OT', "SELECT TOP 1 RTRIM(ISNULL(Serie,'')) + '-' + CONVERT(varchar(20), NumOrden) FROM OT ORDER BY idOT DESC"))) {
    try { $cmd = $c.CreateCommand(); $cmd.CommandText = $q[1]; Log ("  {0,-20} {1}" -f $q[0], $cmd.ExecuteScalar()) } catch { Log ("  {0,-20} (no se pudo: {1})" -f $q[0], $_.Exception.Message) }
  }
  Log 'CIERRE TERMINADO. Ahora, en la app: Ajustes -> GemiCar -> «Comprobar el apagado» y despues «Apagar GemiCar».'
} catch {
  Log ('ERROR: ' + $_.Exception.Message)
  exit 1
} finally { $c.Close() }
