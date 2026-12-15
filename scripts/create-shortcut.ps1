$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$batchPath = Join-Path $projectRoot 'start-app.bat'
$iconPath = Join-Path $projectRoot 'assets\shortcut\rafiq-al-quran.ico'

if (-not (Test-Path -LiteralPath $batchPath)) { throw "start-app.bat was not found: $batchPath" }

$desktopPath = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
if ([string]::IsNullOrWhiteSpace($desktopPath) -or -not (Test-Path -LiteralPath $desktopPath)) {
    $desktopPath = (New-Object -ComObject Shell.Application).Namespace('shell:Desktop').Self.Path
}
if ([string]::IsNullOrWhiteSpace($desktopPath) -or -not (Test-Path -LiteralPath $desktopPath)) {
    throw 'Windows did not provide a writable Desktop folder path for this account.'
}

if (-not (Test-Path -LiteralPath $iconPath)) {
    $node = Get-Command node.exe -ErrorAction Stop
    Push-Location -LiteralPath $projectRoot
    try { & $node.Source (Join-Path $projectRoot 'scripts\create-shortcut-icon.mjs') }
    finally { Pop-Location }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $iconPath)) { throw 'Could not create the shortcut icon from public/icon.svg.' }
}

$shortcutName = ([string][char]0x0631) + ([string][char]0x0641) + ([string][char]0x064A) + ([string][char]0x0642) + ' ' + ([string][char]0x0627) + ([string][char]0x0644) + ([string][char]0x0642) + ([string][char]0x0631) + ([string][char]0x0622) + ([string][char]0x0646) + '.lnk'
$shortcutPath = Join-Path $desktopPath $shortcutName
$shell = New-Object -ComObject WScript.Shell
$temporaryShortcutPath = Join-Path $desktopPath 'RafiqAlQuran-shortcut-temp.lnk'
$shortcut = $shell.CreateShortcut($temporaryShortcutPath)
$shortcut.TargetPath = $env:ComSpec
$shortcut.Arguments = '/c ""{0}""' -f $batchPath
$shortcut.WorkingDirectory = $projectRoot
$shortcut.IconLocation = "$iconPath,0"
$shortcut.Description = 'Rafiq Al-Quran application'
$shortcut.WindowStyle = 1
$shortcut.Save()
Move-Item -LiteralPath $temporaryShortcutPath -Destination $shortcutPath -Force

if (-not (Test-Path -LiteralPath $shortcutPath)) { throw "Shortcut was not created: $shortcutPath" }
Write-Output ('Desktop folder: {0}' -f $desktopPath)
Write-Output ('Shortcut created: {0}' -f $shortcutPath)
Write-Output ('Target: {0} {1}' -f $shortcut.TargetPath, $shortcut.Arguments)
Write-Output ('Start in: {0}' -f $shortcut.WorkingDirectory)
