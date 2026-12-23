param([string]$Name, [string]$Path)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowCapture {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int left, top, right, bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect bounds);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
}
'@
$window = Get-Process -Name $Name | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (!$window) { throw 'No visible application window' }
$bounds = New-Object WindowCapture+Rect
if (![WindowCapture]::GetWindowRect($window.MainWindowHandle, [ref]$bounds)) { throw 'No window bounds' }
$image = [Drawing.Bitmap]::new(($bounds.right - $bounds.left), ($bounds.bottom - $bounds.top))
$graphics = [Drawing.Graphics]::FromImage($image)
$dc = $graphics.GetHdc()
try {
    if (![WindowCapture]::PrintWindow($window.MainWindowHandle, $dc, 2)) { throw 'Window capture failed' }
} finally {
    $graphics.ReleaseHdc($dc)
    $graphics.Dispose()
}
$image.Save($Path, [Drawing.Imaging.ImageFormat]::Png)
$image.Dispose()
