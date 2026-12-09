# telefono_app.ps1 - Talleres Reyman - 28/11/2026 v5
# App Reyman -> telefonos fijos Yealink (SIP-T43U) del taller: cuando alguien pulsa «☎️ Desde el fijo» en la app,
# este programa (en OFICINA2, 192.168.1.12, dentro de la red del taller) le dice a SU telefono que marque el numero.
# Usa la orden «Action URI» de Yealink: https://<IP del telefono>/servlet?key=number=<numero> con el usuario y la
# contraseña de la web del telefono (se guardan cifrados en la app, en Clientes > Llamadas > Telefonos fijos).
# En el telefono tiene que estar permitido: Funciones > Control remoto > «Autorización de lista de IP de URI de acción»
# con la IP de OFICINA2 (192.168.1.12).
# La primera vez el telefono puede preguntar en pantalla si permite el control remoto: pulsar «OK».
#
# v4 (28/11/2026): la orden al telefono va con curl.exe (viene con Windows 11). PowerShell no conseguia la conexion
# segura con el firmware de los T43U («Error inesperado de envio») y el telefono no admite http, asi que la llamada
# no llegaba. El certificado propio del telefono se acepta (-k) solo para las IP de la red del taller (192.168.x.x).
# La contraseña del telefono se le pasa a curl por la entrada estandar (no queda en la linea de ordenes).
#
# v5 (28/11/2026): el telefono dentro de la app. Ademas de marcar, hace las ordenes de la ventanita de llamada:
# contestar, colgar, pasar la llamada a otro y no molestar (teclas del Yealink por Action URI: /servlet?key=X;F_TRANSFER;...).
# Las teclas de cada orden se configuran en la app (Llamadas > Configuracion). Pide las ordenes con ?v=5.
#
# Uso (en OFICINA2, una sola vez y en este orden, en PowerShell):
#   1) -ApiClave   guarda la clave de la App Reyman (la misma que usan los otros programas de OFICINA2)
#   2) (sin nada)  se queda esperando llamadas (para probar: pulsa «☎️ Desde el fijo» en la app; Ctrl+C para salir)
#   3) -Instalar   crea la tarea «App Reyman - telefonos» que lo deja siempre en marcha (tambien al encender)
#   -Estado        muestra la configuracion
param([switch]$ApiClave, [switch]$Instalar, [switch]$Estado)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $dir 'telefono_app.log'
$cfgF = Join-Path $dir 'telefono_app.json'
$URL = 'https://app.talleresreyman.es/api/ingest/telefono'
$TAREA = 'App Reyman - telefonos'
$CURL = Join-Path $env:SystemRoot 'System32\curl.exe'
function Log($t) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $t; Add-Content -Path $log -Value $l -Encoding UTF8; Write-Host $t }
function LeerCfg { if (Test-Path $cfgF) { return (Get-Content $cfgF -Raw | ConvertFrom-Json) }; return [pscustomobject]@{ apiClave = '' } }
function GuardarCfg($c) { $c | ConvertTo-Json | Set-Content -Path $cfgF -Encoding UTF8 }
function Cifrar($t) { ConvertTo-SecureString $t -AsPlainText -Force | ConvertFrom-SecureString }
function Descifrar($t) { $s = ConvertTo-SecureString $t; return [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }

$cfg = LeerCfg
if ($ApiClave) {
    $k = Read-Host 'Pega la clave de la App Reyman para OFICINA2'
    if (-not $k) { throw 'Clave vacia' }
    $cfg.apiClave = Cifrar $k.Trim(); GuardarCfg $cfg; Log 'Clave de la App Reyman guardada (cifrada)'; return
}
if ($Estado) {
    Write-Host "Clave app : $(if ($cfg.apiClave) { 'si' } else { 'NO (ejecuta -ApiClave)' })"
    Write-Host "Tarea     : $(if (Get-ScheduledTask -TaskName $TAREA -ErrorAction SilentlyContinue) { 'instalada' } else { 'no' })"
    Write-Host "curl.exe  : $(if (Test-Path $CURL) { 'si' } else { 'NO (hace falta Windows 10/11 actualizado)' })"
    return
}
if ($Instalar) {
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`"" -WorkingDirectory $dir
    # al encender y, por si se para, se vuelve a lanzar cada 5 minutos (si ya esta en marcha no se duplica)
    $d1 = New-ScheduledTaskTrigger -AtStartup
    $d2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
    $ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 3650)
    $ref = Get-ScheduledTask | Where-Object { $_.TaskName -like 'GemiCar*' } | Select-Object -First 1
    try {
        if ($ref) { Register-ScheduledTask -TaskName $TAREA -Action $accion -Trigger @($d1, $d2) -Settings $ajustes -Principal $ref.Principal -Force | Out-Null }
        else { throw 'sin tarea de referencia' }
    } catch { Register-ScheduledTask -TaskName $TAREA -Action $accion -Trigger @($d1, $d2) -Settings $ajustes -Force | Out-Null }
    Log "Tarea programada '$TAREA' creada (siempre en marcha)"
    return
}

if (-not $cfg.apiClave) { Log 'Falta configurar: -ApiClave'; return }
if (-not (Test-Path $CURL)) { Log 'Falta curl.exe en Windows\System32'; return }
$h = @{ 'x-api-key' = (Descifrar $cfg.apiClave) }

function Marcar($p) {
    $ip = [string]$p.ip
    if ($ip -notmatch '^192\.168\.\d{1,3}\.\d{1,3}$') { return @{ ok = $false; error = "IP del telefono no valida ($ip)" } }
    $orden = [string]$p.orden
    if ($orden -and $orden -notmatch '^[A-Za-z0-9_;]{1,200}$') { return @{ ok = $false; error = "orden no valida ($orden)" } }
    $num = [uri]::EscapeDataString([string]$p.numero)
    $teclas = $(if ($orden) { $orden } else { "number=$num" })
    # usuario y contraseña por la entrada estandar, en formato de configuracion de curl (comillas y \ escapados)
    $usr = ([string]$p.usuario + ':' + [string]$p.clave).Replace('\', '\\').Replace('"', '\"')
    $conf = "user = `"$usr`""
    $ultimo = ''
    foreach ($ruta in @("/servlet?key=$teclas", "/cgi-bin/ConfigManApp.com?key=$teclas")) {
        $code = ($conf | & $CURL -K - -k -s -o NUL -w '%{http_code}' --anyauth --max-time 8 "https://$ip$ruta") 2>$null
        $code = [string]$code
        if ($code -match '^2\d\d$') { return @{ ok = $true } }
        if ($code -eq '401') { return @{ ok = $false; error = 'usuario o contraseña del telefono incorrectos' } }
        if ($code -eq '403') { return @{ ok = $false; error = 'el telefono no permite el control remoto desde OFICINA2 (Action URI)' } }
        $ultimo = $(if ($code -and $code -ne '000') { "respuesta $code" } else { 'sin conexion' })
    }
    return @{ ok = $false; error = "no responde el telefono ($ultimo)" }
}

Log 'En marcha (v5): esperando llamadas y ordenes de la app'
while ($true) {
    try { $r = Invoke-RestMethod -Uri "$URL/pendientes?espera=25&v=5" -Headers $h -TimeoutSec 40 }
    catch { Log "No se pudo consultar la app: $($_.Exception.Message)"; Start-Sleep -Seconds 15; continue }
    foreach ($p in @($r.llamadas)) {
        if (-not $p) { continue }
        $res = Marcar $p
        $que = $(if ($p.orden) { 'orden ' + $p.orden } else { [string]$p.numero })
        Log "Llamada $($p.id): $($p.ip) -> $que = $(if ($res.ok) { 'hecho' } else { 'ERROR ' + $res.error })"
        $cuerpo = @{ ok = [bool]$res.ok; error = [string]$res.error } | ConvertTo-Json -Compress
        try { Invoke-RestMethod -Uri "$URL/$($p.id)/resultado" -Method Post -Headers $h -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($cuerpo)) -TimeoutSec 20 | Out-Null }
        catch { Log "  no se pudo avisar a la app: $($_.Exception.Message)" }
    }
}
