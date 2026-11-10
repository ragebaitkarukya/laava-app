# Asks AskLaava something on the real desktop, the way the user does: summons the panel
# with the system-wide shortcut, types the message and presses Enter. Then it watches the
# browser's window titles and saves screenshots, so there is evidence of what happened.
#
#   powershell -File tests\desktop\ask_on_desktop.ps1 -Message "play the latest video by wemmbu" -ExpectTitle "YouTube" -OutDir <folder>
#
# It types only after confirming AskLaava has the keyboard; otherwise it stops without typing.
param(
  [Parameter(Mandatory = $true)][string]$Message,
  [string]$ExpectTitle = '',
  [string]$OutDir = "$env:TEMP\asklaava-desktop-check",
  [int]$WatchSeconds = 20,
  [switch]$CloseOpenedTab
)

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
'@

function Get-ForegroundProcess {
  $procId = 0
  [void][Fg]::GetWindowThreadProcessId([Fg]::GetForegroundWindow(), [ref]$procId)
  Get-Process -Id $procId -ErrorAction SilentlyContinue
}

function Save-Screenshot([string]$path) {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $full = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($full)
  $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $g.Dispose()
  # Two thirds of the size is still readable and a third of the bytes.
  $small = New-Object System.Drawing.Bitmap $full, ([int]($bounds.Width * 2 / 3)), ([int]($bounds.Height * 2 / 3))
  $small.Save($path, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $full.Dispose(); $small.Dispose()
}

function Get-BrowserTitles {
  Get-Process chrome, msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }
}

New-Item -ItemType Directory -Force $OutDir | Out-Null
$before = @(Get-BrowserTitles)
"Browser windows before: $($before -join ' | ')"

function Assert-AskLaavaHasKeyboard {
  $fg = Get-ForegroundProcess
  if ($fg.ProcessName -eq 'app') { return }
  "STOPPED: after Alt+Space the keyboard was with '$($fg.ProcessName)', not AskLaava. Nothing was typed."
  exit 2
}

# Alt+Space opens the panel, or closes it if it was open and focused. So: summon, step it
# down to hidden with Escape twice (panel -> capsule -> hidden), and summon again: now it opens.
[System.Windows.Forms.SendKeys]::SendWait('% ')
Start-Sleep -Milliseconds 700
Assert-AskLaavaHasKeyboard
[System.Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}')
Start-Sleep -Milliseconds 300
[System.Windows.Forms.SendKeys]::SendWait('% ')
Start-Sleep -Milliseconds 900
Assert-AskLaavaHasKeyboard

# SendKeys treats + ^ % ~ ( ) { } [ ] as commands; send them as literal characters.
$literal = [regex]::Replace($Message, '[+^%~(){}\[\]]', { param($m) "{$($m.Value)}" })
[System.Windows.Forms.SendKeys]::SendWait($literal)
Start-Sleep -Milliseconds 150
$clock = [System.Diagnostics.Stopwatch]::StartNew()
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
"Sent: $Message"

$seenAt = $null
$shots = 0
while ($clock.Elapsed.TotalSeconds -lt $WatchSeconds) {
  Start-Sleep -Milliseconds 100
  $titles = @(Get-BrowserTitles)
  $new = $titles | Where-Object { $before -notcontains $_ }
  if (-not $seenAt -and $new -and (-not $ExpectTitle -or ($new -join ' ') -match [regex]::Escape($ExpectTitle))) {
    $seenAt = $clock.Elapsed.TotalSeconds
    "{0:N2} s after Enter, the browser window is titled: {1}" -f $seenAt, ($new -join ' | ')
    "Foreground app at that moment: $((Get-ForegroundProcess).ProcessName)"
  }
  # Screenshots: one early (the job card at work), then 3 s and 9 s after the page appeared (the frame should differ if it is playing).
  $t = $clock.Elapsed.TotalSeconds
  if ($shots -eq 0 -and $t -ge 0.6) { Save-Screenshot "$OutDir\1-working.jpg"; $shots = 1 }
  if ($shots -eq 1 -and $seenAt -and $t -ge $seenAt + 3) { Save-Screenshot "$OutDir\2-result.jpg"; $shots = 2 }
  if ($shots -eq 2 -and $t -ge $seenAt + 9) { Save-Screenshot "$OutDir\3-later.jpg"; $shots = 3; break }
}
if (-not $seenAt) { Save-Screenshot "$OutDir\2-result.jpg"; "No new browser window title appeared within $WatchSeconds s. Titles now: $((Get-BrowserTitles) -join ' | ')" }

if ($CloseOpenedTab -and $seenAt) {
  $fg = Get-ForegroundProcess
  if ($fg.ProcessName -eq 'chrome' -and $fg.MainWindowTitle -and $before -notcontains $fg.MainWindowTitle) {
    [System.Windows.Forms.SendKeys]::SendWait('^w')
    "Closed the tab the check opened ($($fg.MainWindowTitle))."
  } else {
    "Left the opened tab alone: the foreground window was '$($fg.ProcessName): $($fg.MainWindowTitle)'."
  }
}
"Screenshots in $OutDir"
