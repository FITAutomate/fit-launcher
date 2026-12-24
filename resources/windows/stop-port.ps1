param([Parameter(Mandatory=$true)][int]$Port,[Parameter(Mandatory=$true)][string]$Address,[Parameter(Mandatory=$true)][int]$Owner,[Parameter(Mandatory=$true)][string]$Created,[Parameter(Mandatory=$true)][int]$LauncherPid)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'process-identity.ps1')
# A refusal is an answer, not a fault: the page shows its sentence as it is.
function Refuse([string]$Message){ Write-Output (ConvertTo-Json -InputObject @{ok=$false;message=$Message} -Compress); exit 0 }
$changed='Process identity changed. Inspect again.'
$protected='Protected process. Stop refused.'
$denied='Windows did not let Launchpad stop this process. It may belong to another user or need administrator rights. Nothing was stopped.'
$rows=@(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq $Address })
if(-not @($rows | Where-Object OwningProcess -eq $Owner).Count){Refuse 'Port owner changed. Inspect again.'}
if($Owner -le 4 -or $Owner -eq $LauncherPid -or $Owner -eq $PID){Refuse $protected}
# No WMI process query: Win32_Process can take a minute on a busy workstation.
# One kernel handle gives the create time and the program, and the same handle
# is terminated, so a reused PID cannot be stopped in its place.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class LauncherNative {
 [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr handle, uint code);
 [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr handle, int flags, StringBuilder name, ref int size);
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GetProcessTimes(IntPtr handle, out long created, out long exited, out long kernel, out long user);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 // Terminate plus limited query; the Win32 error is read here, before anything else can reset it.
 public static int Open(int id, out IntPtr handle) { handle = OpenProcess(0x1001, false, id); return handle == IntPtr.Zero ? Marshal.GetLastWin32Error() : 0; }
 public static int Terminate(IntPtr handle) { return TerminateProcess(handle, 1) ? 0 : Marshal.GetLastWin32Error(); }
 public static string Image(IntPtr handle) { StringBuilder name = new StringBuilder(1024); int size = name.Capacity; return QueryFullProcessImageName(handle, 0, name, ref size) ? name.ToString(0, size) : null; }
}
'@
$handle=[IntPtr]::Zero
$openError=[LauncherNative]::Open($Owner,[ref]$handle)
if($openError -eq 5){Refuse $denied}
if($handle -eq [IntPtr]::Zero){Refuse $changed}
$refusal=''
try {
 [long]$createdTime=0;[long]$exitTime=0;[long]$kernelTime=0;[long]$userTime=0
 $image=[LauncherNative]::Image($handle)
 if(-not [LauncherNative]::GetProcessTimes($handle,[ref]$createdTime,[ref]$exitTime,[ref]$kernelTime,[ref]$userTime) -or $exitTime -ne 0 -or (ConvertTo-CreatedText $createdTime) -cne $Created){$refusal=$changed}
 elseif(-not $image){$refusal='Launchpad could not read which program this process runs. Nothing was stopped.'}
 elseif($ProtectedNames -contains [IO.Path]::GetFileNameWithoutExtension($image).ToLower()){$refusal=$protected}
 else {
  $failed=[LauncherNative]::Terminate($handle)
  if($failed -eq 5){$refusal=$denied}
  elseif($failed){throw (New-Object ComponentModel.Win32Exception($failed))}
 }
} finally { [void][LauncherNative]::CloseHandle($handle) }
if($refusal){Refuse $refusal}
ConvertTo-Json -InputObject @{ok=$true} -Compress
