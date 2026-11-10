Add-Type @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
public struct DEVMODE
{
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
    public string dmDeviceName;
    public short dmSpecVersion;
    public short dmDriverVersion;
    public short dmSize;
    public short dmDriverExtra;
    public int dmFields;
    public int dmPositionX;
    public int dmPositionY;
    public int dmDisplayOrientation;
    public int dmDisplayFixedOutput;
    public short dmColor;
    public short dmDuplex;
    public short dmYResolution;
    public short dmTTOption;
    public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
    public string dmFormName;
    public short dmLogPixels;
    public short dmBitsPerPel;
    public int dmPelsWidth;
    public int dmPelsHeight;
    public int dmDisplayFlags;
    public int dmDisplayFrequency;
}

public class DisplayHelper
{
    [DllImport("user32.dll")]
    public static extern bool EnumDisplaySettings(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode);
}
"@

$dev = New-Object DEVMODE
$dev.dmSize = [System.Runtime.InteropServices.Marshal]::SizeOf($dev)
if ([DisplayHelper]::EnumDisplaySettings($null, -1, [ref]$dev)) {
    Write-Output "Monitor: Primary ($($dev.dmDeviceName))"
    Write-Output "Resolution: $($dev.dmPelsWidth)x$($dev.dmPelsHeight)"
    Write-Output "Refresh Rate: $($dev.dmDisplayFrequency) Hz"
} else {
    Write-Output "EnumDisplaySettings failed"
}
