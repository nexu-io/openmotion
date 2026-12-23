$ErrorActionPreference = 'Stop'
# Follow junctions, symbolic links, drive aliases and short names. Missing
# components are appended only after resolving the nearest existing parent.
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class DirectoryHandle {
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern uint GetFinalPathNameByHandle(SafeFileHandle handle,
        StringBuilder path, uint size, uint flags);
}
'@

function Resolve-InstallDirectory([string]$Path) {
    if ($Path -notmatch '^[a-z]:\\' -or $Path.Substring(2).Contains(':')) { throw 'Invalid directory' }
    $current = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $tail = ''
    while ($true) {
        if ($current.Length -eq 2) { $current += '\' }
        $handle = [DirectoryHandle]::CreateFile($current, 0, 7, [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
        $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
        if (!$handle.IsInvalid) {
            try {
                $buffer = New-Object Text.StringBuilder 32768
                $size = [DirectoryHandle]::GetFinalPathNameByHandle($handle, $buffer, 32768, 1)
                if (!$size -or $size -ge 32768) { throw 'Unresolved directory' }
                return $buffer.ToString().TrimEnd('\') + '\' + $tail
            } finally { $handle.Dispose() }
        }
        if ($code -notin 2,3 -or $current.Length -le 3) { throw 'Inaccessible directory' }
        $leaf = [IO.Path]::GetFileName($current)
        if ($leaf -match '[. ]$') { throw 'Ambiguous path' }
        $tail = $leaf + '\' + $tail
        $current = [IO.Path]::GetDirectoryName($current)
    }
}

$candidate = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "candidate.txt"), [Text.Encoding]::Unicode)
$target = Resolve-InstallDirectory $candidate
$owned = @()
$locations = @("$env:LOCALAPPDATA\Programs\Open Design")
foreach ($view in 'Registry32','Registry64') {
    foreach ($hive in 'CurrentUser','LocalMachine') {
        $root = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, $view)
        $registration = $root.OpenSubKey('Software\4b7b26da-c89d-5897-9447-17d03df10979')
        if ($registration) {
            $installed = $registration.GetValue('InstallLocation')
            if ($installed) { $owned += $installed.Trim('"') }
        }
        $entry = $root.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Uninstall\Open Design-release-stable-win')
        if ($entry) {
            $location = $entry.GetValue('InstallLocation')
            if (!$location) { throw 'Missing legacy install location' }
            $locations += $location.Trim('"')
        }
    }
}
foreach ($location in $locations | Select-Object -Unique) {
    $old = Resolve-InstallDirectory $location
    if ($target.StartsWith($old, 'OrdinalIgnoreCase') -or $old.StartsWith($target, 'OrdinalIgnoreCase')) {
        exit 42
    }
}

# Never nest a new installation inside the registered one, even when the
# selected destination is empty or does not yet exist. Paths end in a slash.
$reinstall = $false
foreach ($location in $owned | Select-Object -Unique) {
    $installed = Resolve-InstallDirectory $location
    if ($target -eq $installed) { $reinstall = $true }
    elseif ($target.StartsWith($installed, 'OrdinalIgnoreCase')) { exit 42 }
}

# Include hidden entries. Only a matching product registration and installed
# application can authorize reusing a nonempty destination.
try {
    $entries = [IO.Directory]::GetFileSystemEntries($candidate)
} catch [IO.DirectoryNotFoundException] {
    exit 0
}
if (!$entries.Length) { exit 0 }
if ($reinstall -and
    [IO.File]::Exists((Join-Path $candidate 'OpenDesign.exe')) -and
    [IO.File]::Exists((Join-Path $candidate 'resources\app.asar'))) { exit 0 }
exit 44
