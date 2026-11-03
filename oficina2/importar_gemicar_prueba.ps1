<#
  App Reyman · PRUEBA — carga de datos de GemiCar
  ------------------------------------------------
  Lee GemiCar (SOLO LECTURA: únicamente consultas SELECT, sin bloqueos) y envía los datos a la App de prueba
  (/api/ingest/gestion/<tabla>) en bloques de 2.000 filas, leyendo fila a fila (poca memoria).
  Se puede repetir las veces que haga falta: lo que ya existe se actualiza, no se duplica, y en la carga
  completa se quita de la app lo que se haya borrado en GemiCar (líneas, documentos, propietarios, trabajos, citas).

  Uso (PowerShell, en el PC donde está la base de datos):
    powershell -ExecutionPolicy Bypass -File .\importar_gemicar_prueba.ps1 -Prueba     # datos recientes, para comprobar
    powershell -ExecutionPolicy Bypass -File .\importar_gemicar_prueba.ps1             # carga completa
    powershell -ExecutionPolicy Bypass -File .\importar_gemicar_prueba.ps1 -Solo ot,trabajos

  La clave de la app (la que da deploy/instalar.sh, «importador») va en un fichero clave_prueba.txt
  junto a este script, para no escribirla en la consola.
#>
param(
  [string]$Servidor = 'localhost\SQLEXPRESS',
  [string]$Base = 'GEMICAR_LECTURA',
  [string]$Url = 'https://prueba.talleresreyman.es',
  [string]$FicheroClave = (Join-Path $PSScriptRoot 'clave_prueba.txt'),
  [string[]]$Solo = @(),
  [ValidateRange(1, 5000)][int]$Bloque = 2000,
  [switch]$Prueba
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
# Con -File, «-Solo ot,trabajos» llega como un único texto: se separa por comas
$Solo = @($Solo | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Url = $Url.TrimEnd('/')

if (-not (Test-Path $FicheroClave)) { throw "No encuentro $FicheroClave. Crea ese fichero con la clave «importador» de la App de prueba." }
$Clave = (Get-Content $FicheroClave -Raw).Trim()

# --- Consultas (solo lectura). Los nombres de columna son los que espera la app. Fechas como texto ISO. ---
$DOC_TOT = @"
  ISNULL(X.BaseImp1,0)+ISNULL(X.BaseImp2,0)+ISNULL(X.BaseImp3,0) AS base,
  ISNULL(X.TIva1,0)+ISNULL(X.TIva2,0)+ISNULL(X.TIva3,0) AS cuota_iva,
  ISNULL(X.TRecEquiv1,0)+ISNULL(X.TRecEquiv2,0)+ISNULL(X.TRecEquiv3,0) AS cuota_recargo,
  CASE WHEN ISNULL(X.RecEquiv1,0)+ISNULL(X.RecEquiv2,0)+ISNULL(X.RecEquiv3,0) > 0 THEN 1 ELSE 0 END AS recargo_eq,
  X.Iva1 AS iva1, X.BaseImp1 AS base1, X.TIva1 AS cuota1, X.RecEquiv1 AS rec1, X.TRecEquiv1 AS crec1,
  X.Iva2 AS iva2, X.BaseImp2 AS base2, X.TIva2 AS cuota2, X.RecEquiv2 AS rec2, X.TRecEquiv2 AS crec2,
  X.Iva3 AS iva3, X.BaseImp3 AS base3, X.TIva3 AS cuota3, X.RecEquiv3 AS rec3, X.TRecEquiv3 AS crec3,
  X.NombreCliente AS nombre_cliente, X.NIF AS nif, X.DireccionCliente AS direccion, X.Matricula AS matricula,
  LTRIM(ISNULL(X.Marca,'') + ' ' + ISNULL(X.Modelo,'')) AS vehiculo, X.KM AS km, X.DtoEspecial AS dto_especial,
  FP.Descripcion AS forma_pago, CAST(X.Observaciones AS varchar(2000)) AS observaciones,
  X.idCliente AS cliente, X.idOT AS ot
"@
$LIN = "L.idLinea AS id, L.idLinea AS orden, L.TipoArticulo AS tipo_articulo, L.CodigoArticulo AS codigo, L.Descripcion AS descripcion, L.Unidades AS unidades, L.Precio AS precio, L.Descuento AS dto, I.Iva AS iva"

$PASOS = @(
  @{ n='catalogo'; tipo='tipo_articulo'; sql="SELECT RTRIM(Codigo) AS clave, DescripcionTiposArticulos AS nombre, MO AS mo, PI AS pi, RE AS re FROM TiposArticulos" },
  @{ n='catalogo'; tipo='forma_pago'; sql="SELECT CAST(Codigo AS varchar(10)) AS clave, Descripcion AS nombre, NumRecibos AS recibos, Baja AS baja FROM FormaPago" },
  @{ n='catalogo'; tipo='iva'; sql="SELECT CAST(idIva AS varchar(10)) AS clave, Iva AS iva, Recargo AS recargo FROM Iva" },
  @{ n='catalogo'; tipo='situacion_recambio'; sql="SELECT CAST(idSituacionesRecambiosOT AS varchar(10)) AS clave, Descripcion AS nombre FROM SituacionesRecambiosOT" },
  @{ n='catalogo'; tipo='operario'; sql="SELECT CAST(Codigo AS varchar(10)) AS clave, Nombre AS nombre, BAJA AS baja FROM Operarios" },
  @{ n='clientes'; sql=@"
SELECT C.idCliente AS id, C.CodigoCliente AS codigo, C.NombreCliente AS nombre, C.CIF AS nif, C.DireccionCliente AS direccion,
  C.PoblacionCliente AS poblacion, C.CPostalCliente AS cp, C.ProvinciaCliente AS provincia, C.Telefono AS telefono, C.Telefono2 AS movil,
  C.EmailCliente AS email, FP.Descripcion AS forma_pago, C.TipoIva AS tipo_iva, C.CLIENTEBLOQUEADO AS bloqueado,
  CAST(C.Observaciones AS varchar(2000)) AS observaciones, CONVERT(varchar(19), C.FechaAlta, 126) AS alta
FROM Clientes C LEFT JOIN FormaPago FP ON FP.idFormaPago = C.idFormaPago
"@ },
  @{ n='vehiculos'; sql=@"
SELECT V.idVehiculo AS id, V.Matricula AS matricula, V.Bastidor AS bastidor, V.Marca AS marca, V.Modelo AS modelo, V.Color AS color,
  TC.Descripcion AS combustible, CONVERT(varchar(10), V.FechaUltimaITV, 23) AS fecha_itv, CAST(V.Observaciones AS varchar(2000)) AS observaciones
FROM Vehiculos V LEFT JOIN TiposCombustible TC ON TC.idTipoCombustible = V.idTipoCombustible
"@ },
  @{ n='propietarios'; sql="SELECT idVehiculoClientes AS id, idVehiculo AS vehiculo, idCliente AS cliente, Baja AS baja FROM VehiculosClientes" },
  @{ prueba="O.idOT IN (SELECT TOP 300 idOT FROM OT ORDER BY idOT DESC)"; n='ot'; sql=@"
SELECT O.idOT AS id, O.Serie AS serie, O.NumOrden AS numero, O.idCliente AS cliente, O.idVehiculo AS vehiculo,
  CONVERT(varchar(19), O.FechaEntrada, 126) AS fecha_entrada, CONVERT(varchar(19), O.FechaPrevistaEntrega, 126) AS fecha_prevista,
  CONVERT(varchar(19), O.FechaReparacion, 126) AS fecha_reparacion, O.Km AS km, O.Deposito AS deposito, O.Averias AS averias,
  O.Observaciones AS observaciones, O.Estado AS estado, O.idSituacionesOt AS situacion, O.idSituacionesRecambiosOT AS situacion_recambio,
  M.Nombre AS aseguradora, O.Movil AS movil
FROM OT O LEFT JOIN Mutuas M ON M.idMutua = O.idMutua
"@ },
  @{ prueba="T.idOt IN (SELECT TOP 300 idOT FROM OT ORDER BY idOT DESC)"; n='trabajos'; sql=@"
SELECT T.idManoObra AS id, T.idOt AS ot, ISNULL(NULLIF(T.descripcionTrabajo,''), TR.Descripcion) AS descripcion,
  CASE WHEN T.HorasEstipuladas IS NULL THEN NULL ELSE DATEPART(hour, T.HorasEstipuladas) * 60 + DATEPART(minute, T.HorasEstipuladas) END AS minutos_previstos,
  T.MinutosFacturados AS minutos_facturados, OP.Nombre AS operario, T.Estado AS estado
FROM TrabajosOT T LEFT JOIN Trabajos TR ON TR.idTrabajo = T.idTrabajo LEFT JOIN Operarios OP ON OP.idOperario = T.idOperarioAsignado
"@ },
  @{ prueba="A.idArticulo IN (SELECT TOP 500 idArticulo FROM Articulo ORDER BY FechaUltimaVenta DESC)"; n='articulos'; sql=@"
SELECT A.idArticulo AS id, A.CodigoArticulo AS codigo, A.Descripcion AS descripcion, RTRIM(TA.Codigo) AS tipo_articulo, F.Descripcion AS familia,
  A.PVP1 AS pvp, A.PrecioMedioEntrada AS pme, I.Iva AS iva, S.stock AS stock, A.ControlStock AS control_stock,
  CONVERT(varchar(10), A.FechaUltimaVenta, 23) AS ultima_venta
FROM Articulo A LEFT JOIN TiposArticulos TA ON TA.idTipo = A.idTipoArticulo LEFT JOIN Familias F ON F.idFamilia = A.idFamilia
  LEFT JOIN Iva I ON I.idIva = A.IVA
  LEFT JOIN (SELECT idArticulo, SUM(Stock) AS stock FROM StockAlmacen GROUP BY idArticulo) S ON S.idArticulo = A.idArticulo
"@ },
  @{ prueba="X.IdPresupuesto IN (SELECT TOP 200 IdPresupuesto FROM Presupuestos ORDER BY IdPresupuesto DESC)"; n='documentos'; tipo='P'; sql=@"
SELECT X.IdPresupuesto AS id, 'PRE' AS serie, X.NumPresupuesto AS numero, CONVERT(varchar(10), X.FechaPresupuesto, 23) AS fecha,
  NULL AS presupuesto, X.Estado AS estado, X.Aceptado AS aceptado, X.TFactura AS total, 0 AS rectificativa,
$DOC_TOT
FROM Presupuestos X LEFT JOIN FormaPago FP ON FP.idFormaPago = X.idFormaPago
"@ },
  @{ prueba="L.idPresupuesto IN (SELECT TOP 200 IdPresupuesto FROM Presupuestos ORDER BY IdPresupuesto DESC)"; n='lineas'; tipo='P'; sql="SELECT $LIN, L.idPresupuesto AS doc, NULL AS albaran FROM LPresupuestos L LEFT JOIN Iva I ON I.idIva = L.TipoIva" },
  @{ prueba="X.IdAlbaran IN (SELECT TOP 200 IdAlbaran FROM Albaranes ORDER BY IdAlbaran DESC)"; n='documentos'; tipo='A'; sql=@"
SELECT X.IdAlbaran AS id, X.Serie AS serie, X.NumAlbaran AS numero, CONVERT(varchar(10), X.FechaAlbaran, 23) AS fecha,
  X.idPresupuesto AS presupuesto, X.Estado AS estado, X.AlbaranAceptado AS aceptado, X.TAlbaran AS total, 0 AS rectificativa,
$DOC_TOT
FROM Albaranes X LEFT JOIN FormaPago FP ON FP.idFormaPago = X.idFormaPago
"@ },
  @{ prueba="L.idAlbaran IN (SELECT TOP 200 IdAlbaran FROM Albaranes ORDER BY IdAlbaran DESC)"; n='lineas'; tipo='A'; sql="SELECT $LIN, L.idAlbaran AS doc, NULL AS albaran FROM LAlbaranes L LEFT JOIN Iva I ON I.idIva = L.TipoIva" },
  @{ prueba="X.IdFactura IN (SELECT TOP 200 IdFactura FROM Facturas ORDER BY IdFactura DESC)"; n='documentos'; tipo='F'; sql=@"
SELECT X.IdFactura AS id, X.Serie AS serie, X.NumFactura AS numero, CONVERT(varchar(10), X.FechaFactura, 23) AS fecha,
  NULL AS presupuesto, X.Estado AS estado, 0 AS aceptado, X.TFactura AS total,
  CASE WHEN ISNULL(X.IdTipoFacturaRectificativa,0) > 0 OR X.Serie IN ('FR','03') THEN 1 ELSE 0 END AS rectificativa,
$DOC_TOT
FROM Facturas X LEFT JOIN FormaPago FP ON FP.idFormaPago = X.idFormaPago
"@ },
  @{ prueba="L.idFactura IN (SELECT TOP 200 IdFactura FROM Facturas ORDER BY IdFactura DESC)"; n='lineas'; tipo='F'; sql="SELECT $LIN, L.idFactura AS doc, L.idAlbaran AS albaran FROM LFacturas L LEFT JOIN Iva I ON I.idIva = L.TipoIva" },
  @{ n='citas'; sql=@"
SELECT P.idProgramacionVehiculos AS id, CONVERT(varchar(19), P.FechaReservada, 126) AS fecha, P.idCliente AS cliente, P.idVehiculo AS vehiculo,
  P.IDOT AS ot, P.NombreCliente AS nombre, ISNULL(NULLIF(P.TelefonoMovil,''), P.Telefono) AS telefono, P.Matricula AS matricula,
  P.Averias AS averia, P.CitaConfirmada AS confirmada
FROM ProgramacionVehiculos P
"@ }
)


# Tablas en las que, tras la carga completa, se quitan de la app los registros borrados en GemiCar
$SINCRONIZAR = @('propietarios', 'trabajos', 'documentos', 'lineas', 'citas')

function Enviar([string]$ruta, $cuerpo) {
  $json = ConvertTo-Json -InputObject $cuerpo -Depth 4 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  for ($intento = 1; $intento -le 4; $intento++) {
    try {
      return Invoke-RestMethod -Method Post -Uri "$Url$ruta" -Headers @{ 'x-api-key' = $Clave } -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 300
    } catch {
      $codigo = 0
      if ($_.Exception.Response) { $codigo = [int]$_.Exception.Response.StatusCode }
      $detalle = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
      # Solo se reintenta si no hubo respuesta o el servidor estaba reiniciando (502/503/504); el resto fallaría igual
      if ($intento -eq 4 -or ($codigo -ne 0 -and $codigo -notin 502, 503, 504)) { throw "Error $codigo en $ruta : $detalle" }
      Write-Host ("   reintento {0} ({1})" -f $intento, $detalle) -ForegroundColor Yellow
      Start-Sleep -Seconds (10 * $intento)
    }
  }
}

$cadena = "Server=$Servidor;Database=$Base;Integrated Security=True;ApplicationIntent=ReadOnly;TrustServerCertificate=True"
$inicio = Get-Date
Write-Host "Carga de GemiCar ($Servidor / $Base) -> $Url" -ForegroundColor Cyan
if ($Prueba) { Write-Host 'Modo prueba: clientes y vehículos completos; solo las últimas OT, documentos y artículos. No se borra nada.' -ForegroundColor Yellow }
$errores = 0
foreach ($p in $PASOS) {
  $nombre = $p.n + $(if ($p.tipo) { ':' + $p.tipo } else { '' })
  if ($Solo.Count -and -not ($Solo -contains $p.n -or $Solo -contains $nombre)) { continue }
  $sql = $p.sql
  if ($Prueba -and $p.prueba) { $sql = $sql + "`nWHERE " + $p.prueba }
  $ruta = "/api/ingest/gestion/$($p.n)" + $(if ($p.tipo) { "?tipo=$($p.tipo)" } else { '' })
  $t0 = Get-Date; $n = 0; $guardadas = 0; $sin = 0
  $ids = New-Object 'System.Collections.Generic.List[int]'
  $cn = New-Object System.Data.SqlClient.SqlConnection($cadena)
  try {
    $cn.Open()
    $cmd = $cn.CreateCommand(); $cmd.CommandTimeout = 900
    # Lectura sin bloqueos: nunca frena a GemiCar
    $cmd.CommandText = "SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; " + $sql
    $rd = $cmd.ExecuteReader()
    $cols = @(for ($i = 0; $i -lt $rd.FieldCount; $i++) { $rd.GetName($i) })
    $lote = New-Object System.Collections.ArrayList
    while ($true) {
      $hay = $rd.Read()
      if ($hay) {
        $o = [ordered]@{}
        for ($i = 0; $i -lt $cols.Count; $i++) {
          $v = $rd.GetValue($i)
          if ($v -is [System.DBNull]) { $v = $null }
          elseif ($v -is [string]) { $v = $v.Replace([string][char]0, '') }
          elseif ($v -is [bool]) { $v = [int]$v }
          $o[$cols[$i]] = $v
        }
        [void]$lote.Add($o); $n++
        if ($cols[0] -eq 'id' -and $null -ne $o['id']) { $ids.Add([int]$o['id']) }
      }
      if ($lote.Count -ge $Bloque -or (-not $hay -and $lote.Count -gt 0)) {
        $r = Enviar $ruta @{ filas = $lote }
        $guardadas += $r.guardadas; $sin += $r.sinEnlace
        $lote = New-Object System.Collections.ArrayList
        Write-Progress -Activity $nombre -Status "$n filas enviadas"
      }
      if (-not $hay) { break }
    }
    $rd.Close()
    Write-Progress -Activity $nombre -Completed
    $borrados = ''
    if (-not $Prueba -and $SINCRONIZAR -contains $p.n -and $ids.Count -gt 0) {
      $rutaV = "/api/ingest/gestion/$($p.n)/vigentes" + $(if ($p.tipo) { "?tipo=$($p.tipo)" } else { '' })
      $rv = Enviar $rutaV @{ ids = $ids.ToArray() }
      $borrados = "  $($rv.borrados) borrados"
    }
    $seg = [Math]::Round(((Get-Date) - $t0).TotalSeconds)
    Write-Host ("{0,-24} {1,8} leidas  {2,8} guardadas  {3,6} sin enlace  {4,4} s{5}" -f $nombre, $n, $guardadas, $sin, $seg, $borrados)
  } catch {
    $errores++
    Write-Host ("{0,-24} ERROR: {1}" -f $nombre, $_.Exception.Message) -ForegroundColor Red
  } finally { $cn.Close() }
}
if ($errores) { Write-Host ("Terminado con {0} tabla(s) con error. Revisa los mensajes en rojo." -f $errores) -ForegroundColor Red; exit 1 }
Write-Host ("Terminado en {0} min." -f [Math]::Round(((Get-Date) - $inicio).TotalMinutes, 1)) -ForegroundColor Green
