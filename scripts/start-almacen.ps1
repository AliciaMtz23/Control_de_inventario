# Vigilante de arranque para Almacen: prende backend y frontend, y los reinicia
# solos si se caen. Pensado para correr desde la carpeta de Inicio de Windows
# (shell:startup) para que arranque solo al iniciar sesion en la maquina.
#
# Para moverlo a otra laptop:
#   1. Copiar toda la carpeta del proyecto (incluye este script y server/.env)
#   2. Correr "npm install" en la raiz y en server/
#   3. Crear un acceso directo a este script en shell:startup (ver README de la carpeta scripts)
#
# Todo lo que hace este script (y cualquier error) queda registrado en
# scripts\watchdog.log y scripts\backend.log / scripts\frontend.log

$root = Split-Path -Parent $PSScriptRoot
$logDir = $PSScriptRoot
$watchdogLog = Join-Path $logDir "watchdog.log"
$npmCmd = "C:\Program Files\nodejs\npm.cmd"

function Log($msg) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg"
    Add-Content -Path $watchdogLog -Value $line -ErrorAction SilentlyContinue
}

function Test-Port($port) {
    try {
        $result = Test-NetConnection -ComputerName localhost -Port $port -WarningAction SilentlyContinue -ErrorAction Stop
        return $result.TcpTestSucceeded
    } catch {
        return $false
    }
}

function Start-Backend {
    Log "Iniciando backend..."
    try {
        Start-Process -FilePath $npmCmd `
            -ArgumentList "run", "dev" `
            -WorkingDirectory "$root\server" `
            -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $logDir "backend.log") `
            -RedirectStandardError (Join-Path $logDir "backend.err.log")
        Log "Backend: Start-Process ejecutado sin excepcion."
    } catch {
        Log "Backend: ERROR al iniciar - $_"
    }
}

function Start-Frontend {
    # "preview" sirve la version compilada (npm run build) - mucho mas rapida por Wi-Fi
    # que "dev". Si se editó el código del frontend, hay que correr "npm run build" de
    # nuevo para que esos cambios lleguen a la tablet.
    Log "Iniciando frontend (preview)..."
    try {
        Start-Process -FilePath $npmCmd `
            -ArgumentList "run", "preview" `
            -WorkingDirectory $root `
            -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $logDir "frontend.log") `
            -RedirectStandardError (Join-Path $logDir "frontend.err.log")
        Log "Frontend: Start-Process ejecutado sin excepcion."
    } catch {
        Log "Frontend: ERROR al iniciar - $_"
    }
}

Log "=== Vigilante arrancando (PID $PID) ==="
Log "root=$root npmCmd=$npmCmd npmExiste=$(Test-Path $npmCmd)"

while ($true) {
    if (-not (Test-Port 3001)) {
        Log "Backend caido, reiniciando..."
        Start-Backend
    }
    if (-not (Test-Port 5173)) {
        Log "Frontend caido, reiniciando..."
        Start-Frontend
    }
    Start-Sleep -Seconds 20
}
