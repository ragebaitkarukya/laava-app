# Prints what Windows says about AskLaava's overlay window right now: whether clicks
# pass through it, whether it has the keyboard, and where it is. Read-only.
#
#   powershell -NoProfile -File tests/desktop/overlay_state.ps1
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class LaavaWin {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lparam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lparam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hwnd, int index);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static string Title(IntPtr hwnd) { var sb = new StringBuilder(512); GetWindowText(hwnd, sb, 512); return sb.ToString(); }
}
'@
$appIds = @(Get-Process -Name app -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id })
$found = New-Object System.Collections.ArrayList
$cb = [LaavaWin+EnumProc] {
  param($hwnd, $l)
  $procId = 0
  [void][LaavaWin]::GetWindowThreadProcessId($hwnd, [ref]$procId)
  if ($appIds -contains $procId -and [LaavaWin]::Title($hwnd) -eq 'AskLaava') { [void]$found.Add($hwnd) }
  return $true
}
[void][LaavaWin]::EnumWindows($cb, [IntPtr]::Zero)
if ($found.Count -eq 0) { 'AskLaava window not found'; exit 1 }
$hwnd = $found[0]
$ex = [LaavaWin]::GetWindowLongPtr($hwnd, -20).ToInt64()
$rect = New-Object LaavaWin+RECT
[void][LaavaWin]::GetWindowRect($hwnd, [ref]$rect)
$fg = [LaavaWin]::GetForegroundWindow()
$cursor = New-Object LaavaWin+POINT
[void][LaavaWin]::GetCursorPos([ref]$cursor)
[pscustomobject]@{
  visible        = [LaavaWin]::IsWindowVisible($hwnd)
  clickThrough   = ($ex -band 0x20) -ne 0     # WS_EX_TRANSPARENT
  layered        = ($ex -band 0x80000) -ne 0  # WS_EX_LAYERED
  toolWindow     = ($ex -band 0x80) -ne 0     # WS_EX_TOOLWINDOW
  topmost        = ($ex -band 0x8) -ne 0      # WS_EX_TOPMOST
  noActivate     = ($ex -band 0x8000000) -ne 0 # WS_EX_NOACTIVATE
  hasKeyboard    = ($fg -eq $hwnd)
  inFront        = [LaavaWin]::Title($fg)
  rect           = "$($rect.Left),$($rect.Top) $($rect.Right - $rect.Left)x$($rect.Bottom - $rect.Top)"
  pointer        = @($cursor.X, $cursor.Y)  # where the real pointer is (read only)
} | ConvertTo-Json -Compress
