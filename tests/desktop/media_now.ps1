# Prints what Windows says is playing right now, per app (the same source as the
# media keys and the volume flyout). With -Pause, pauses every session first.
# Read-only otherwise.
#
#   powershell -NoProfile -File tests/desktop/media_now.ps1 [-Pause]
param([switch]$Pause)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait(5000)
  $task.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$sessions = @($manager.GetSessions())
if ($Pause) { foreach ($s in $sessions) { [void](Await ($s.TryPauseAsync()) ([bool])) }; Start-Sleep -Milliseconds 400 }
$out = foreach ($s in $sessions) {
  $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  [pscustomobject]@{ app = $s.SourceAppUserModelId; status = "$($s.GetPlaybackInfo().PlaybackStatus)"; title = $p.Title; artist = $p.Artist }
}
ConvertTo-Json -Compress -InputObject @($out)
