$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$url = 'http://127.0.0.1:4173/'
$stdoutLog = Join-Path $env:TEMP 'RafiqAlQuran-preview.out.log'
$stderrLog = Join-Path $env:TEMP 'RafiqAlQuran-preview.err.log'

try {
    Set-Location -LiteralPath $projectRoot
    $node = Get-Command node.exe -ErrorAction Stop
    $npmPath = Join-Path (Split-Path -Parent $node.Source) 'npm.cmd'
    if (-not (Test-Path -LiteralPath $npmPath)) { throw "npm.cmd is missing beside Node.js: $npmPath" }

    # Stop an old Node/Vite listener from this project. Never kill an unrelated process.
    $listenerRows = netstat.exe -ano -p tcp | Select-String -Pattern '^\s*TCP\s+\S+:4173\s+\S+\s+LISTENING\s+(\d+)\s*$'
    $listenerIds = @($listenerRows | ForEach-Object { [int]$_.Matches[0].Groups[1].Value } | Sort-Object -Unique)
    foreach ($listenerId in $listenerIds) {
        $owner = Get-Process -Id $listenerId -ErrorAction SilentlyContinue
        if ($null -eq $owner) { continue }
        if ($owner.ProcessName -ne 'node') {
            throw "Port 4173 is occupied by $($owner.ProcessName) (PID $listenerId). Close that application, then retry."
        }
        Write-Host "Stopping old Node preview listener (PID $listenerId)..."
        Stop-Process -Id $listenerId -Force
    }
    Start-Sleep -Milliseconds 500

    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'node_modules'))) {
        Write-Host 'Installing dependencies...'
        & $npmPath install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE." }
    }

    Write-Host 'Building and verifying Quran data...'
    & $npmPath run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE." }

    $viteCli = Join-Path $projectRoot 'node_modules\vite\bin\vite.js'
    if (-not (Test-Path -LiteralPath $viteCli)) { throw "Vite executable was not found: $viteCli" }
    $arguments = @('"' + $viteCli + '"', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort')
    $server = Start-Process -FilePath $node.Source -ArgumentList $arguments -WorkingDirectory $projectRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog

    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($server.HasExited) {
            $serverError = if (Test-Path -LiteralPath $stderrLog) { Get-Content -LiteralPath $stderrLog -Raw } else { '' }
            throw "Preview server exited with code $($server.ExitCode). $serverError"
        }
        try {
            $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        $serverError = if (Test-Path -LiteralPath $stderrLog) { Get-Content -LiteralPath $stderrLog -Raw } else { '' }
        throw "Preview did not answer at $url within 30 seconds. $serverError"
    }

    Write-Host "Ready: $url"
    $edgeCandidates = @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe')
    )
    $edge = $edgeCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
    if ($edge) { Start-Process -FilePath $edge -ArgumentList $url }
    else { Start-Process $url }
    Write-Host "Preview logs: $stdoutLog and $stderrLog"
} catch {
    Write-Error $_.Exception.Message
    if (Test-Path -LiteralPath $stderrLog) {
        $details = Get-Content -LiteralPath $stderrLog -Raw
        if ($details) { Write-Host $details }
    }
    exit 1
}
