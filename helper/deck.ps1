# Petit programme Windows qui execute les actions du deck.
# Il lit une commande par ligne sur l'entree standard (id, nom, arguments en base64)
# et repond sur la sortie standard. Il ne parle qu'au serveur Node qui l'a lance.
$ErrorActionPreference = 'Stop'
$source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Deck.cs'))
Add-Type -TypeDefinition $source -ReferencedAssemblies 'System.Drawing'

function Get-DeckApps {
  # Nom du programme pour chaque raccourci du menu Demarrer (sert a fermer l'appli ensuite)
  $exe = @{}
  $shell = New-Object -ComObject WScript.Shell
  $dirs = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'))
  foreach ($d in $dirs) {
    if (-not (Test-Path -LiteralPath $d)) { continue }
    foreach ($f in Get-ChildItem -LiteralPath $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue) {
      try {
        $l = $shell.CreateShortcut($f.FullName)
        $p = ''
        if ($l.Arguments -match '--processStart\s+"?([^"\s]+)\.exe') { $p = $Matches[1] }
        elseif ($l.TargetPath -like '*.exe') { $p = [IO.Path]::GetFileNameWithoutExtension($l.TargetPath) }
        if ($p) { $exe[$f.BaseName] = $p }
      } catch { }
    }
  }
  $lines = foreach ($a in Get-StartApps) { "$($a.Name)`t$($a.AppID)`t$($exe[$a.Name])" }
  return ($lines -join "`n")
}

# ---------- Lecteurs de musique ----------
# Windows tient une session par lecteur (Spotify, navigateur...). On ne parle qu'a celle qu'on vise.
$script:manager = $null
$script:asTask = $null

function Wait-WinRT($operation, [Type]$type) {
  if (-not $script:asTask) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $script:asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  }
  $task = $script:asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait(3000)) { throw 'MEDIA_TIMEOUT' }
  return $task.Result
}

function Get-SpotifySession {
  if (-not $script:manager) {
    $t = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $script:manager = Wait-WinRT ($t::RequestAsync()) $t
  }
  foreach ($s in $script:manager.GetSessions()) { if ($s.SourceAppUserModelId -match 'spotify') { return $s } }
  return $null
}

# Video lancee dans un navigateur (YouTube et les autres). Celle qui joue passe d'abord.
function Get-VideoSession {
  [void](Get-SpotifySession)
  $all = @($script:manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -notmatch 'spotify' -and $_.SourceAppUserModelId -match 'chrome|msedge|edge|firefox|brave|opera|vivaldi|youtube|^[0-9A-F]{16}$' })
  foreach ($s in $all) { if ("$($s.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') { return $s } }
  if ($all.Count) { return $all[0] }
  return $null
}

function Get-MediaProperties($session) {
  return Wait-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime])
}

function Get-Position($session, $playing) {
  $t = $session.GetTimelineProperties()
  $p = $t.Position.TotalSeconds
  if ($playing -and $t.LastUpdatedTime.Year -gt 2000) { $p += ([DateTimeOffset]::Now - $t.LastUpdatedTime).TotalSeconds }
  $end = $t.EndTime.TotalSeconds
  $upd = 0; if ($t.LastUpdatedTime.Year -gt 2000) { $upd = $t.LastUpdatedTime.ToUnixTimeMilliseconds() }
  return @([Math]::Max(0, [Math]::Min($p, $end)), $end, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), $upd)
}

function Get-MediaState($s) {
  if (-not $s) { return '' }
  $info = $s.GetPlaybackInfo()
  $playing = "$($info.PlaybackStatus)" -eq 'Playing'
  $m = Get-MediaProperties $s
  $pos = Get-Position $s $playing
  return (@{ playing = $playing; title = "$($m.Title)"; artist = "$($m.Artist)"; album = "$($m.AlbumTitle)"; pos = [Math]::Round($pos[0], 2); at = $pos[2]; upd = $pos[3]; dur = [Math]::Round($pos[1], 1); app = "$($s.SourceAppUserModelId)"
    shuffle = [bool]$info.IsShuffleActive; repeat = "$($info.AutoRepeatMode)" } | ConvertTo-Json -Compress)
}

function Invoke-Media($s, $what, $value) {
  $info = $s.GetPlaybackInfo()
  $playing = "$($info.PlaybackStatus)" -eq 'Playing'
  switch ($what) {
    'playpause' { if ($playing) { $op = $s.TryPauseAsync() } else { $op = $s.TryPlayAsync() } }
    'play' { $op = $s.TryPlayAsync() }
    'pause' { $op = $s.TryPauseAsync() }
    'stop' { $op = $s.TryPauseAsync() }
    'next' { $op = $s.TrySkipNextAsync() }
    'prev' { $op = $s.TrySkipPreviousAsync() }
    'shuffle' { $op = $s.TryChangeShuffleActiveAsync(-not [bool]$info.IsShuffleActive) }
    'repeat' {
      $modes = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
      $next = switch ("$($info.AutoRepeatMode)") { 'None' { 'List' } 'List' { 'Track' } default { 'None' } }
      $op = $s.TryChangeAutoRepeatModeAsync($modes::$next)
    }
    'seek' { $op = $s.TryChangePlaybackPositionAsync([long]([double]::Parse($value, [Globalization.CultureInfo]::InvariantCulture) * 10000000)) }
    'jump' {
      $p = Get-Position $s $playing
      $to = [Math]::Max(0, [Math]::Min($p[0] + [double]::Parse($value, [Globalization.CultureInfo]::InvariantCulture), $p[1]))
      $op = $s.TryChangePlaybackPositionAsync([long]($to * 10000000))
    }
    default { throw 'MEDIA_REFUSED' }
  }
  if (-not (Wait-WinRT $op ([bool]))) { throw 'MEDIA_REFUSED' }
  return ''
}

function Get-MediaArt($s, $square) {
  if (-not $s) { return '' }
  $ref = (Get-MediaProperties $s).Thumbnail
  if (-not $ref) { return '' }
  $stream = Wait-WinRT ($ref.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime])
  $open = @([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 })[0]
  $net = $open.Invoke($null, @($stream))
  $mem = New-Object System.IO.MemoryStream
  try { $net.CopyTo($mem); if (-not $square) { return [Convert]::ToBase64String($mem.ToArray()) }; return [Deck]::Run('crop', [string[]]@([Convert]::ToBase64String($mem.ToArray()))) } finally { $net.Dispose(); $mem.Dispose() }
}

# ---------- Choix de l'ecran dans la fenetre de partage de Discord ----------
# Discord ne donne pas de commande pour ca : on trouve ses boutons par leur nom, comme un lecteur d'ecran.
function Push-Element($e) {
  $x = $e
  for ($i = 0; $i -lt 4 -and $x; $i++) {
    $p = $null
    if ($x.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); return }
    if ($x.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select(); return }
    $x = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($x)
  }
  $r = $e.Current.BoundingRectangle
  if (-not $r.IsEmpty) { [void][Deck]::Run('clickat', [string[]]@([string][int]($r.X + $r.Width / 2), [string][int]($r.Y + $r.Height / 2))) }
}
# Tout ce que Discord affiche, fenetre par fenetre (le stream peut avoir la sienne)
function Get-DiscordNodes([string]$name) {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
  $p = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if (-not $p) { return @() }
  $auto = [System.Windows.Automation.AutomationElement]
  $cache = New-Object System.Windows.Automation.CacheRequest
  foreach ($q in 'NameProperty', 'ControlTypeProperty', 'BoundingRectangleProperty') { $cache.Add($auto::$q) }
  $same = New-Object System.Windows.Automation.PropertyCondition($auto::ProcessIdProperty, $p.Id)
  $out = New-Object System.Collections.ArrayList
  foreach ($w in $auto::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $same)) {
    $scope = $cache.Activate()
    try { foreach ($n in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { if ($n.Cached.Name) { [void]$out.Add($n) } } } catch { } finally { $scope.Dispose() }
  }
  return $out.ToArray()
}
function Get-NodeKey($n) { return $n.Cached.ControlType.ProgrammaticName + ' ' + $n.Cached.Name }
# Avant d'ouvrir la fenetre de partage : on note ce qui est deja la, pour ne regarder ensuite que ce qui est nouveau
function Set-DiscordBefore([string]$name) {
  [void][Deck]::Run('dpi', [string[]]@())
  $script:before = @{}
  # Discord ne decrit sa fenetre qu'apres une premiere demande
  if (@(Get-DiscordNodes $name).Count -lt 20) { Start-Sleep -Milliseconds 900 }
  foreach ($n in @(Get-DiscordNodes $name)) { $script:before[(Get-NodeKey $n)] = 1 }
}
function Select-DiscordScreen([string]$name, [int]$number) {
  if ($null -eq $script:before) { $script:before = @{} }
  $tile = '^(\u00c9cran|Screen|Moniteur|Monitor|Affichage|Display)\s*(\d+)(\D|$)'
  $tab = '^(\u00c9crans?|\u00c9cran entier|\u00c9crans entiers|\u00c9cran complet|Tout l.\u00e9cran|Screens?|Entire Screens?|Moniteurs?|Affichages?)$'
  $go = '^(Passer en direct|Go Live|Lancer (le |un )?(live|stream|direct)|D\u00e9marrer (le |un )?(live|stream|direct)|Commencer (le |\u00e0 )?(stream|streamer|diffuser)|Start Stream(ing)?|Streamer|Stream|Partager|Share|Partager l.\u00e9cran)$'
  $start = [DateTime]::UtcNow; $done = $false; $tabbed = 0; $guess = $false; $seen = New-Object System.Collections.ArrayList
  while (-not $done -and ([DateTime]::UtcNow - $start).TotalSeconds -lt 11) {
    $new = @(@(Get-DiscordNodes $name) | Where-Object { -not $script:before.ContainsKey((Get-NodeKey $_)) })
    foreach ($n in $new) { $k = Get-NodeKey $n; if ($seen.Count -lt 120 -and -not $seen.Contains($k)) { [void]$seen.Add($k) } }
    $hit = @($new | Where-Object { $_.Cached.Name -match $tile -and [int]$Matches[2] -eq $number }) | Select-Object -Last 1
    if ($hit) { Push-Element $hit; $done = $true; break }
    if ($tabbed -lt 3) {
      $t = @($new | Where-Object { $_.Cached.Name -match $tab }) | Select-Object -Last 1
      if ($t) { Push-Element $t; $tabbed++ }
      elseif (-not $guess -and ([DateTime]::UtcNow - $start).TotalSeconds -gt 3) {
        # Onglet au nom inconnu : les ecrans sont le deuxieme, apres les applis
        $tabs = @($new | Where-Object { $_.Cached.ControlType -eq [System.Windows.Automation.ControlType]::TabItem })
        if ($tabs.Count -ge 2) { Push-Element $tabs[1]; $guess = $true }
      }
    }
    Start-Sleep -Milliseconds 250
  }
  if (-not $done) { return "non`n" + ($seen -join "`n") }
  # Selon la version de Discord, un clic suffit ou il faut encore confirmer
  $start = [DateTime]::UtcNow
  while (([DateTime]::UtcNow - $start).TotalSeconds -lt 4) {
    Start-Sleep -Milliseconds 350
    $b = @(@(Get-DiscordNodes $name) | Where-Object { $_.Cached.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Cached.Name -match $go -and -not $script:before.ContainsKey((Get-NodeKey $_)) }) | Select-Object -Last 1
    if ($b) { Push-Element $b; break }
  }
  return 'ok'
}

# Fenetres de navigateur dont l'onglet affiche est YouTube
function Get-YouTubeWindows {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
  $auto = [System.Windows.Automation.AutomationElement]
  $out = @()
  foreach ($w in $auto::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
    try {
      if ($w.Current.Name -notmatch 'YouTube') { continue }
      if ((Get-Process -Id $w.Current.ProcessId).ProcessName -match '^(chrome|msedge|firefox|brave|opera|vivaldi|chromium|arc|zen|librewolf)') { $out += $w }
    } catch { }
  }
  return $out
}
# Le bouton du lecteur : son raccourci (Maj+N) est le meme dans toutes les langues
function Find-YouTubeButton($w, $what) {
  $auto = [System.Windows.Automation.AutomationElement]
  $cache = New-Object System.Windows.Automation.CacheRequest
  foreach ($q in 'NameProperty', 'AcceleratorKeyProperty') { $cache.Add($auto::$q) }
  $kinds = @([System.Windows.Automation.ControlType]::Button, [System.Windows.Automation.ControlType]::Hyperlink | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition($auto::ControlTypeProperty, $_) })
  $either = New-Object System.Windows.Automation.OrCondition([System.Windows.Automation.Condition[]]$kinds)
  if ($what -eq 'next') { $key = '(shift|maj)\s*\+\s*n\b'; $name = '^(suivante?|vid\u00e9o suivante|next|next video)$' }
  else { $key = '(shift|maj)\s*\+\s*p\b'; $name = '^(pr\u00e9c\u00e9dente?|vid\u00e9o pr\u00e9c\u00e9dente|previous|previous video)$' }
  $scope = $cache.Activate()
  try { $all = @($w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $either)) } finally { $scope.Dispose() }
  $hit = @($all | Where-Object { $_.Cached.AcceleratorKey -match $key -or $_.Cached.Name -match $key }) | Select-Object -First 1
  if (-not $hit) { $hit = @($all | Where-Object { $_.Cached.Name -match $name }) | Select-Object -First 1 }
  return $hit
}
function Wait-NewVideo($title, $seconds) {
  $start = [DateTime]::UtcNow
  while (([DateTime]::UtcNow - $start).TotalSeconds -lt $seconds) {
    Start-Sleep -Milliseconds 200
    try { $s = Get-VideoSession; if ($s) { $t = "$((Get-MediaProperties $s).Title)"; if ($t -and $t -ne $title) { return $true } } } catch { $script:manager = $null }
  }
  return $false
}
# Le navigateur repond parfois oui sans rien faire : on verifie, sinon on appuie sur le bouton de YouTube, puis sur son raccourci
function Skip-Video($what) {
  $s = Get-VideoSession
  if (-not $s) { throw 'NO_VIDEO' }
  $title = "$((Get-MediaProperties $s).Title)"
  $log = @("commande $what", "navigateur $($s.SourceAppUserModelId)")
  $can = $s.GetPlaybackInfo().Controls
  if ($what -eq 'next') { $offered = [bool]$can.IsNextEnabled } else { $offered = [bool]$can.IsPreviousEnabled }
  $log += "proposee $offered"
  if ($offered) {
    $yes = $false
    try { [void](Invoke-Media $s $what ''); $yes = $true } catch { }
    $log += "acceptee $yes"
    if ($yes -and (Wait-NewVideo $title 2.5)) { return 'ok' }
  }
  $windows = @(Get-YouTubeWindows)
  $log += "fenetres YouTube $($windows.Count)"
  foreach ($w in $windows) {
    try {
      $b = Find-YouTubeButton $w $what
      if (-not $b) { Start-Sleep -Milliseconds 900; $b = Find-YouTubeButton $w $what }
      $log += "bouton $([bool]$b)"
      $p = $null
      if ($b -and $b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) {
        $p.Invoke()
        if (Wait-NewVideo $title 3) { return 'ok' }
        $log += 'bouton sans effet'
      }
    } catch { $log += "erreur bouton $($_.Exception.Message)" }
  }
  if ($windows.Count) {
    $h = [IntPtr]$windows[0].Current.NativeWindowHandle
    if ([Deck]::Run('frontwindow', [string[]]@("$($h.ToInt64())")) -eq '1') {
      Start-Sleep -Milliseconds 200
      # Jamais de lettre dans un champ de texte (recherche, commentaire)
      $kind = [System.Windows.Automation.AutomationElement]::FocusedElement.Current.ControlType
      if ($kind -ne [System.Windows.Automation.ControlType]::Edit -and $kind -ne [System.Windows.Automation.ControlType]::ComboBox) {
        $letter = '78'; if ($what -eq 'prev') { $letter = '80' }
        [void][Deck]::Run('keys', [string[]]@("16,$letter"))
        if (Wait-NewVideo $title 3) { return 'ok' }
        $log += 'raccourci sans effet'
      } else { $log += 'champ de texte actif' }
    } else { $log += 'fenetre pas venue devant' }
  }
  return "non`n" + ($log -join "`n")
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Split("`t")
  if ($parts.Length -lt 2) { continue }
  $list = New-Object 'System.Collections.Generic.List[string]'
  for ($i = 2; $i -lt $parts.Length; $i++) { $list.Add($utf8.GetString([Convert]::FromBase64String($parts[$i]))) }
  try {
    switch ($parts[1]) {
      'apps' { $r = Get-DeckApps }
      'media' { $s = Get-SpotifySession; if (-not $s) { throw 'NO_SPOTIFY' }; $r = Invoke-Media $s $list[0] $list[1] }
      'video' { $s = Get-VideoSession; if (-not $s) { throw 'NO_VIDEO' }; $r = Invoke-Media $s $list[0] $list[1] }
      'skipvideo' { $r = Skip-Video $list[0] }
      'videoart' { $r = Get-MediaArt (Get-VideoSession) $false }
      'art' { $r = Get-MediaArt (Get-SpotifySession) $true }
      'pickready' { Set-DiscordBefore $list[0]; $r = '' }
      'pickscreen' { $r = Select-DiscordScreen $list[0] ([int]$list[1]) }
      'state' {
        $r = [Deck]::Run('state', $list.ToArray())
        # Un souci de lecteur ne doit pas cacher le reste de l'etat
        try { $media = Get-MediaState (Get-SpotifySession) } catch { $media = ''; $script:manager = $null }
        $video = ''
        if ($list.Count -gt 1 -and $list[1]) { try { $video = Get-MediaState (Get-VideoSession) } catch { $script:manager = $null } }
        $r = $r + "`n" + $media + "`n" + $video
      }
      default { $r = [Deck]::Run($parts[1], $list.ToArray()) }
    }
    $ok = 'ok'
  } catch {
    $e = $_.Exception
    while ($e.InnerException) { $e = $e.InnerException }
    $r = $e.Message
    $ok = 'err'
  }
  [Console]::Out.WriteLine($parts[0] + "`t" + $ok + "`t" + [Convert]::ToBase64String($utf8.GetBytes([string]$r)))
  [Console]::Out.Flush()
}
