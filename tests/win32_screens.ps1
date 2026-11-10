Add-Type -AssemblyName System.Windows.Forms
$screens = [System.Windows.Forms.Screen]::AllScreens
foreach ($s in $screens) {
    [PSCustomObject]@{
        DeviceName = $s.DeviceName
        Bounds = $s.Bounds.ToString()
        Primary = $s.Primary
        BitsPerPixel = $s.BitsPerPixel
    } | Format-List
}

# Also query Win32_VideoController
Get-CimInstance Win32_VideoController | Select-Object Name, CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate | Format-List
