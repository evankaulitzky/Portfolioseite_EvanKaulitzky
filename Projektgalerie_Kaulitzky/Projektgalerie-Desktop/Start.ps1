param(
    [string]$Datenordner = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Projektgalerie3D')
)

$ErrorActionPreference = 'Stop'
$title = 'Projektgalerie 3D'
$gallery = Join-Path (Split-Path -Parent $PSScriptRoot) 'Projektgalerie'
$Datenordner = [IO.Path]::GetFullPath($Datenordner)
$null = [IO.Directory]::CreateDirectory($Datenordner)
$windowFile = Join-Path $Datenordner 'fenster.pid'
$portFile = Join-Path $Datenordner 'port'
$ready = Join-Path $Datenordner ([guid]::NewGuid().ToString('N') + '.bereit')
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $hash = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Datenordner.ToUpperInvariant()))
} finally {
    $sha.Dispose()
}
$name = 'Local\Projektgalerie3D-' + [BitConverter]::ToString($hash).Replace('-', '')
$owned = $false
$mutex = [Threading.Mutex]::new($true, $name, [ref]$owned)

try {
    if (-not $owned) {
        if (Test-Path -LiteralPath $windowFile) {
            $windowId = 0
            if ([int]::TryParse([IO.File]::ReadAllText($windowFile), [ref]$windowId)) {
                $existing = Get-Process -Id $windowId -ErrorAction SilentlyContinue
                if ($existing -and $existing.ProcessName -eq 'msedge') {
                    [void](New-Object -ComObject WScript.Shell).AppActivate($windowId)
                }
            }
        }
        return
    }

    $edge = @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) |
        Where-Object { $_ } |
        ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } |
        Where-Object { [IO.File]::Exists($_) } |
        Select-Object -First 1
    if (-not $edge) { throw 'Microsoft Edge muss installiert sein.' }

    $port = 18765
    if ([IO.File]::Exists($portFile)) {
        $storedPort = 0
        if ([int]::TryParse([IO.File]::ReadAllText($portFile), [ref]$storedPort) -and
            $storedPort -ge 18765 -and $storedPort -le 65515) { $port = $storedPort }
    }
    $serverScript = Join-Path $gallery 'serve.ps1'
    $serverArgs = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$serverScript`" -Port $port -ReadyFile `"$ready`" -LauncherId $PID"
    $powershell = Join-Path $PSHOME 'powershell.exe'
    $server = Start-Process -FilePath $powershell -ArgumentList $serverArgs -WindowStyle Hidden -PassThru
    try {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $selectedPort = 0
        while (-not $server.HasExited -and $timer.Elapsed.TotalSeconds -lt 15) {
            if ([IO.File]::Exists($ready)) {
                try {
                    if ([int]::TryParse([IO.File]::ReadAllText($ready), [ref]$selectedPort)) { break }
                } catch [IO.IOException] { }
            }
            Start-Sleep -Milliseconds 100
        }
        if ($selectedPort -eq 0) { throw 'Der lokale Start der Projektgalerie ist fehlgeschlagen.' }
        [IO.File]::WriteAllText($portFile, [string]$selectedPort)
        $profile = Join-Path $Datenordner 'Profil'
        $url = "http://localhost:$selectedPort/?programm=1"
        $edgeArgs = "--no-first-run --no-default-browser-check --disable-background-mode --user-data-dir=`"$profile`" --app=`"$url`""
        $edgeStart = [Diagnostics.ProcessStartInfo]::new($edge, $edgeArgs)
        $edgeStart.UseShellExecute = $false
        $window = [Diagnostics.Process]::Start($edgeStart)
        try {
            [IO.File]::WriteAllText($windowFile, [string]$window.Id)
            $window.WaitForExit()
            if ($window.ExitCode -ne 0) { throw 'Das Programmfenster konnte nicht gestartet werden.' }
        } finally {
            $window.Dispose()
        }
    } finally {
        if (-not $server.HasExited) { $server.Kill(); $server.WaitForExit() }
        $server.Dispose()
    }
} catch {
    if ($env:PROJEKTGALERIE_STARTTEST) { throw }
    [void](New-Object -ComObject WScript.Shell).Popup($_.Exception.Message, 0, $title, 16)
    exit 1
} finally {
    if ($owned) {
        [IO.File]::Delete($windowFile)
        [IO.File]::Delete($ready)
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
