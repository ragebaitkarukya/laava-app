# How much of each open app can Windows find without looking at the picture?
#
# Teach, Guide and Do need AskLaava to find controls on the screen (the "Add"
# menu, a "Save" button). Windows' accessibility interface (UI Automation) hands
# them over by name and position for apps that support it; apps that paint
# their own interface (Blender, most games) expose next to nothing, and for
# those the control has to be found in a screenshot instead.
#
# For every window that is open, this counts what UI Automation exposes: all
# controls, those with a name, and those that can be pressed through it
# (buttons, menu items, links, list rows) without a pointer. Each window is
# walked twice: Chromium-based apps (Chrome, Spotify, VS Code, Claude) only
# switch their accessibility on when first asked.
#
# Read-only: it presses nothing and opens nothing.
#
#   powershell -NoProfile -File tests/desktop/measure_controls.ps1 [-Only "blender|notepad"]
param([string]$Only = '')
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$AE = [System.Windows.Automation.AutomationElement]
$true_ = [System.Windows.Automation.Condition]::TrueCondition

function Walk($window) {
  $request = New-Object System.Windows.Automation.CacheRequest
  foreach ($p in @($AE::NameProperty, $AE::ControlTypeProperty, $AE::IsInvokePatternAvailableProperty, $AE::IsSelectionItemPatternAvailableProperty, $AE::IsExpandCollapsePatternAvailableProperty, $AE::IsTogglePatternAvailableProperty)) { $request.Add($p) }
  $scope = $request.Activate()
  try { $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $true_) } finally { $scope.Dispose() }
  $named = 0; $pressable = 0; $types = @{}; $samples = New-Object System.Collections.ArrayList
  foreach ($e in $all) {
    $c = $e.Cached
    $type = $c.ControlType.ProgrammaticName -replace 'ControlType\.', ''
    $types[$type] = 1 + [int]$types[$type]
    $hasName = -not [string]::IsNullOrWhiteSpace($c.Name)
    if ($hasName) { $named++ }
    $canPress = $e.GetCachedPropertyValue($AE::IsInvokePatternAvailableProperty) -or $e.GetCachedPropertyValue($AE::IsSelectionItemPatternAvailableProperty) -or $e.GetCachedPropertyValue($AE::IsExpandCollapsePatternAvailableProperty) -or $e.GetCachedPropertyValue($AE::IsTogglePatternAvailableProperty)
    if ($hasName -and $canPress) {
      $pressable++
      if ($samples.Count -lt 6 -and $c.Name.Length -le 28) { [void]$samples.Add($c.Name) }
    }
  }
  [pscustomobject]@{ all = $all.Count; named = $named; pressable = $pressable; samples = ($samples -join ', '); types = (($types.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 4 | ForEach-Object { "$($_.Key) $($_.Value)" }) -join ', ') }
}

$windows = $AE::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $true_)
$rows = foreach ($w in $windows) {
  $title = $w.Current.Name
  if ([string]::IsNullOrWhiteSpace($title) -or $w.Current.ClassName -in @('Shell_TrayWnd', 'Progman', 'WorkerW') -or $title -eq 'AskLaava') { continue }
  $program = try { (Get-Process -Id $w.Current.ProcessId -ErrorAction Stop).ProcessName } catch { '?' }
  if ($Only -and "$title $program" -notmatch $Only) { continue }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    [void](Walk $w)            # the first ask wakes a Chromium app's accessibility
    Start-Sleep -Milliseconds 2000
    $r = Walk $w
    [pscustomobject]@{ program = $program; window = $title.Substring(0, [Math]::Min(38, $title.Length)); controls = $r.all; named = $r.named; pressable = $r.pressable; ms = $sw.ElapsedMilliseconds; mostly = $r.types; examples = $r.samples }
  } catch {
    [pscustomobject]@{ program = $program; window = $title.Substring(0, [Math]::Min(38, $title.Length)); controls = 0; named = 0; pressable = 0; ms = $sw.ElapsedMilliseconds; mostly = "could not be read: $($_.Exception.Message)"; examples = '' }
  }
}
$rows | Sort-Object pressable -Descending | Format-Table program, window, controls, named, pressable, ms -AutoSize | Out-String -Width 200
foreach ($r in $rows | Sort-Object pressable -Descending) { "{0,-22} {1}`n{2,-22} e.g. {3}" -f $r.program, $r.mostly, '', $r.examples }
