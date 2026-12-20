# Startet einen einfachen lokalen Webserver fuer die Galerie (offline).
# Aufruf:  powershell -ExecutionPolicy Bypass -File serve.ps1   ->  http://localhost:8765/
#
# Bei Bedarf startet eine verschluesselte "Handy-Bruecke" (https) im WLAN, damit ein Smartphone
# als Kamera fuer die Gestensteuerung dienen kann. Das Handy erkennt die Geste selbst und schickt
# nur das Ergebnis ("weiter", "zurueck", "tippen", ...) an den PC. Es werden keine Bilder uebertragen.
# Handys erlauben die Kamera nur ueber https - dafuer wird einmalig ein selbst signiertes
# Zertifikat im Zertifikatspeicher des Benutzers angelegt (ohne Administratorrechte).
param(
  [int]$Port = 8765, [int]$PhonePort = 9443, [switch]$Open, [switch]$NoPhone,
  [string]$ReadyFile, [int]$LauncherId, [string]$ContentRoot
)
$root = if ($ContentRoot) { [IO.Path]::GetFullPath($ContentRoot) } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$rootPrefix = $root.TrimEnd('\') + '\'
$launcher = if ($LauncherId) { Get-Process -Id $LauncherId -ErrorAction Stop }
$types = @{
  '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8';
  '.css'='text/css; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.jpg'='image/jpeg';
  '.jpeg'='image/jpeg'; '.gif'='image/gif'; '.svg'='image/svg+xml'; '.ico'='image/x-icon'; '.webp'='image/webp'; '.pdf'='application/pdf';
  '.wasm'='application/wasm'; '.pck'='application/octet-stream'; '.mp3'='audio/mpeg'; '.ogg'='audio/ogg'; '.wav'='audio/wav';
  '.woff'='font/woff'; '.woff2'='font/woff2'; '.ttf'='font/ttf'; '.eot'='application/vnd.ms-fontobject'; '.txt'='text/plain; charset=utf-8'
}

# Gemeinsamer Zustand zwischen Webserver und Handy-Bruecke
$shared = [hashtable]::Synchronized(@{
  seq = 0; events = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList));
  lastPhone = [datetime]::MinValue; url = $null; error = $null
})

$listener = $null
foreach ($p in $Port..($Port + 20)) {
  $l = $null
  try {
    $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $p)
    $l.Start(); $listener = $l; $Port = $p; break
  } catch { if ($l) { $l.Stop() } }
}
if (-not $listener) { Write-Host "Der lokale Galerie-Server konnte nicht gestartet werden (Ports $Port bis $($Port + 20))."; exit 1 }

# ---------------------------------------------------------------- Handy-Bruecke (https im WLAN)
function Get-LanIp {
  try {
    $cfg = Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    if ($cfg) { return ($cfg.IPv4Address | Select-Object -First 1).IPAddress }
  } catch { }
  $a = [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and -not $_.ToString().StartsWith('169.254') } | Select-Object -First 1
  if ($a) { return $a.ToString() }
  return $null
}

$bridgeScript = {
  param($root, $shared, $phonePort, $cert, $types)
  $tcp = $null
  foreach ($pp in $phonePort..($phonePort + 10)) {
    try { $t = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Any, $pp); $t.Start(); $tcp = $t; break } catch { }
  }
  if (-not $tcp) { $shared.error = "Kein freier Port fuer die Handy-Bruecke"; $shared.url = $null; return }
  $shared.url = "https://" + $shared.ip + ":" + $pp + "/"
  while ($true) {
    $client = $null
    try {
      $client = $tcp.AcceptTcpClient()
      $client.ReceiveTimeout = 4000; $client.SendTimeout = 4000
      $ssl = New-Object System.Net.Security.SslStream($client.GetStream(), $false)
      $ssl.ReadTimeout = 4000; $ssl.WriteTimeout = 4000
      $ssl.AuthenticateAsServer($cert, $false, [System.Security.Authentication.SslProtocols]::Tls12, $false)

      # Anfrage lesen (Kopfzeilen bis Leerzeile, dann ggf. Inhalt)
      $buf = New-Object byte[] 16384; $len = 0; $headEnd = -1
      while ($headEnd -lt 0 -and $len -lt $buf.Length) {
        $n = $ssl.Read($buf, $len, $buf.Length - $len); if ($n -le 0) { break }
        $len += $n
        $txt = [Text.Encoding]::ASCII.GetString($buf, 0, $len); $headEnd = $txt.IndexOf("`r`n`r`n")
      }
      if ($headEnd -lt 0) { $client.Close(); continue }
      $lines = $txt.Substring(0, $headEnd) -split "`r`n"
      $parts = $lines[0] -split ' '; $method = $parts[0]; $target = $parts[1]
      $clen = 0
      foreach ($h in $lines) { if ($h -match '^Content-Length:\s*(\d+)') { $clen = [int]$Matches[1] } }
      $bodyStart = $headEnd + 4; $have = $len - $bodyStart
      while ($have -lt $clen -and $len -lt $buf.Length) { $n = $ssl.Read($buf, $len, $buf.Length - $len); if ($n -le 0) { break }; $len += $n; $have += $n }
      $body = if ($clen -gt 0) { [Text.Encoding]::UTF8.GetString($buf, $bodyStart, [Math]::Min($clen, $have)) } else { '' }

      $path = ($target -split '\?')[0]
      $status = '200 OK'; $ctype = 'text/plain; charset=utf-8'; $bytes = [Text.Encoding]::UTF8.GetBytes('ok')
      if ($path -eq '/' -or $path -eq '/handy') {
        $status = '302 Found'; $bytes = @(); $extra = "Location: /apps/rezept-gesten/phone.html`r`n"
      } elseif ($path -eq '/api/phone/gesture' -and $method -eq 'POST') {
        $dir = $body.Trim()
        if (@('weiter', 'zurueck', 'links', 'rechts', 'hoch', 'runter', 'tippen') -contains $dir) {
          $shared.seq++
          [void]$shared.events.Add(@{ id = $shared.seq; dir = $dir })
          while ($shared.events.Count -gt 50) { $shared.events.RemoveAt(0) }
        }
        $shared.lastPhone = Get-Date
      } elseif ($path -eq '/api/phone/ping') {
        $shared.lastPhone = Get-Date
      } else {
        # Dateien: nur die Handy-Seite und ihre Skripte
        $rel = [Uri]::UnescapeDataString($path).TrimStart('/')
        $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
        $recipeRoot = (Join-Path $root 'apps\rezept-gesten') + '\'
        if ($full.StartsWith($recipeRoot, [StringComparison]::OrdinalIgnoreCase) -and [IO.File]::Exists('\\?\' + $full)) {
          $ext = [IO.Path]::GetExtension($full).ToLower()
          $ctype = if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' }
          $bytes = [IO.File]::ReadAllBytes('\\?\' + $full)
        } else { $status = '404 Not Found'; $bytes = [Text.Encoding]::UTF8.GetBytes('nicht gefunden') }
      }
      if (-not $extra) { $extra = '' }
      $head = "HTTP/1.1 $status`r`nContent-Type: $ctype`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-cache`r`n$extra" + "Connection: close`r`n`r`n"
      $hb = [Text.Encoding]::ASCII.GetBytes($head)
      $ssl.Write($hb, 0, $hb.Length); if ($bytes.Length) { $ssl.Write($bytes, 0, $bytes.Length) }
      $ssl.Flush(); $extra = $null
    } catch { }
    finally { if ($client) { try { $client.Close() } catch { } } }
  }
}

function Start-PhoneBridge {
  if ($NoPhone -or $shared.url) { return }
  if ($script:phoneBridgeJob -and -not $script:phoneBridgeJob.IsCompleted) { return }
  if ($script:phoneBridge) { $script:phoneBridge.Dispose() }
  $shared.error = $null
  try {
    $ip = Get-LanIp
    if (-not $ip) { throw 'Kein WLAN/Netzwerk gefunden' }
    $fn = "Projektgalerie Handy-Bruecke $ip"
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.FriendlyName -eq $fn -and $_.NotAfter -gt (Get-Date).AddDays(7) -and $_.HasPrivateKey } | Select-Object -First 1
    if (-not $cert) {
      $cert = New-SelfSignedCertificate -Subject 'CN=Projektgalerie Handy-Bruecke' -FriendlyName $fn `
        -TextExtension @("2.5.29.17={text}IPAddress=$ip&DNS=localhost") -CertStoreLocation Cert:\CurrentUser\My `
        -KeyAlgorithm RSA -KeyLength 2048 -Provider 'Microsoft Enhanced RSA and AES Cryptographic Provider' `
        -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(3)
    }
    $shared.ip = $ip
    $script:phoneBridge = [PowerShell]::Create()
    [void]$script:phoneBridge.AddScript($bridgeScript).AddArgument($root).AddArgument($shared).AddArgument($PhonePort).AddArgument($cert).AddArgument($types)
    $script:phoneBridgeJob = $script:phoneBridge.BeginInvoke()
    for ($w = 0; $w -lt 30 -and -not $shared.url -and -not $shared.error; $w++) { Start-Sleep -Milliseconds 100 }
    if (-not $shared.url -and -not $shared.error) { $shared.error = 'Handy-Bruecke startet noch. Bitte erneut verbinden.' }
  } catch {
    $shared.error = "$_"
  }
}

if ($NoPhone) { $shared.error = 'Handy-Bruecke ist deaktiviert' }
$browserUrl = "http://localhost:$Port/"
Write-Host ""
Write-Host "  Projektgalerie laeuft auf $browserUrl"
Write-Host "  Dieses Fenster offen lassen. Zum Beenden einfach schliessen."
Write-Host ""
if ($Open) {
  try { Start-Process -FilePath $browserUrl -ErrorAction Stop }
  catch { Write-Host "Bitte diese Adresse im Browser oeffnen: $browserUrl" }
}
if ($ReadyFile) { [IO.File]::WriteAllText($ReadyFile, [string]$Port) }

function Send-Response($stream, $status, $type = 'text/plain', [byte[]]$body = @(), [switch]$Head) {
  $header = "HTTP/1.1 $status`r`nContent-Type: $type`r`nContent-Length: $($body.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
  $bytes = [Text.Encoding]::ASCII.GetBytes($header)
  $stream.Write($bytes, 0, $bytes.Length)
  if (-not $Head -and $body.Length) { $stream.Write($body, 0, $body.Length) }
}

function Send-Json($stream, $object) {
  $body = [Text.Encoding]::UTF8.GetBytes(($object | ConvertTo-Json -Compress -Depth 4))
  Send-Response $stream '200 OK' $types['.json'] $body
}

function Serve-Request($stream, $header) {
  $request = ($header -split "`r`n", 2)[0] -split ' '
  if ($request.Count -ne 3 -or $request[1] -notmatch '^/(?!/)') {
    Send-Response $stream '400 Bad Request'; return
  }
  if ($header -notmatch "(?im)^Host:[ \t]*(localhost|127\.0\.0\.1):${Port}[ \t]*\r?$") {
    Send-Response $stream '403 Forbidden'; return
  }
  $method = $request[0]
  if ($method -notin 'GET','HEAD') { Send-Response $stream '405 Method Not Allowed'; return }
  $target = [Uri]::new([Uri]$browserUrl, $request[1])
  $rel = [Uri]::UnescapeDataString($target.AbsolutePath).TrimStart('/')
  if ($method -eq 'GET' -and $rel -eq 'api/phone/info') {
    Start-PhoneBridge
    $connected = ((Get-Date) - $shared.lastPhone).TotalSeconds -lt 6
    Send-Json $stream @{ ok = [bool]$shared.url; url = $shared.url; connected = $connected; seq = $shared.seq; error = $shared.error }
    return
  }
  if ($method -eq 'GET' -and $rel -eq 'api/phone/events') {
    $since = 0
    if ($target.Query -match '[?&]since=(\d+)(?:&|$)') { [void][int]::TryParse($Matches[1], [ref]$since) }
    $list = @($shared.events.ToArray() | Where-Object { $_.id -gt $since } | ForEach-Object { @{ id = $_.id; dir = $_.dir } })
    $connected = ((Get-Date) - $shared.lastPhone).TotalSeconds -lt 6
    Send-Json $stream @{ seq = $shared.seq; connected = $connected; events = $list }
    return
  }

  if (-not $rel) { $rel = 'index.html' }
  $path = [IO.Path]::GetFullPath((Join-Path $root $rel))
  $long = '\\?\' + $path
  if (-not $path.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    Send-Response $stream '404 Not Found'; return
  }
  if ([IO.Directory]::Exists($long)) { $path = Join-Path $path 'index.html'; $long = '\\?\' + $path }
  $relative = $path.Substring($rootPrefix.Length).Replace('\','/')
  if (($relative -notmatch '^(apps|assets|unterlagen|vendor)/' -and
      $relative -notin 'index.html','exhibits.js','gallery-ui.js','gallery-scene.js','gallery.css','portfolio.css') -or
      -not [IO.File]::Exists($long)) {
    Send-Response $stream '404 Not Found'; return
  }
  $extension = [IO.Path]::GetExtension($path)
  $type = if ($types[$extension]) { $types[$extension] } else { 'application/octet-stream' }
  Send-Response $stream '200 OK' $type ([IO.File]::ReadAllBytes($long)) -Head:($method -eq 'HEAD')
}

# Keep speculative browser connections queued until their request arrives.
$clients = [Collections.Generic.List[object]]::new()
$buffer = [byte[]]::new(16384)
try {
  while (-not $launcher -or -not $launcher.HasExited) {
    while ($clients.Count -lt 32 -and $listener.Pending()) {
      $client = $listener.AcceptTcpClient()
      $client.SendTimeout = 2000
      $clients.Add(@{ Client = $client; Header = ''; Until = [DateTime]::UtcNow.AddSeconds(5) })
    }
    $processed = $false
    for ($i = $clients.Count - 1; $i -ge 0; $i--) {
      $connection = $clients[$i]
      $client = $connection.Client
      $stream = $null
      try {
        if ($client.Available -eq 0 -and [DateTime]::UtcNow -lt $connection.Until) { continue }
        if ($client.Available -gt 0) {
          $stream = $client.GetStream()
          $count = $stream.Read($buffer, 0, [Math]::Min($client.Available, $buffer.Length))
          $connection.Header += [Text.Encoding]::ASCII.GetString($buffer, 0, $count)
          if ($connection.Header.Length -ge $buffer.Length) { Send-Response $stream '431 Request Header Fields Too Large' }
          elseif ($connection.Header.Contains("`r`n`r`n")) { Serve-Request $stream $connection.Header }
          elseif ($count -gt 0 -and [DateTime]::UtcNow -lt $connection.Until) { continue }
        }
      } catch {
        if ($stream) { try { Send-Response $stream '500 Internal Server Error' } catch { } }
      }
      $client.Dispose()
      $clients.RemoveAt($i)
      $processed = $true
    }
    if (-not $processed) { Start-Sleep -Milliseconds 10 }
  }
} finally {
  foreach ($connection in $clients) { $connection.Client.Dispose() }
  $listener.Stop()
}
