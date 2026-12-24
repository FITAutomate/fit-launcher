$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
# No WMI process query: Win32_Process can take a minute on a busy workstation.
# The system process list gives every name and create time without opening a
# process, and a command line is read only for a process that owns a listener.
$native=@'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class LauncherProc { public int Id; public string Image; public long CreateTime; }
public static class LauncherScan {
 [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int infoClass, IntPtr info, int length, out int returned);
 [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr handle, int infoClass, IntPtr info, int length, out int returned);
 [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 // SYSTEM_PROCESS_INFORMATION (class 5): CreateTime, ImageName (UNICODE_STRING) and UniqueProcessId.
 public static LauncherProc[] Processes() {
  bool x64 = IntPtr.Size == 8;
  int bufferAt = x64 ? 64 : 60, idAt = x64 ? 80 : 68;
  int length = 1 << 20;
  IntPtr buffer = Marshal.AllocHGlobal(length);
  try {
   int returned, status;
   while ((status = NtQuerySystemInformation(5, buffer, length, out returned)) == unchecked((int)0xC0000004)) {
    length = Math.Max(returned, length) + (1 << 16);
    Marshal.FreeHGlobal(buffer);
    buffer = IntPtr.Zero;
    buffer = Marshal.AllocHGlobal(length);
   }
   if (status != 0) throw new InvalidOperationException("The system process list could not be read (0x" + status.ToString("X8") + ").");
   List<LauncherProc> rows = new List<LauncherProc>();
   long offset = 0;
   while (true) {
    IntPtr entry = new IntPtr(buffer.ToInt64() + offset);
    LauncherProc row = new LauncherProc();
    row.CreateTime = Marshal.ReadInt64(entry, 32);
    int nameLength = Marshal.ReadInt16(entry, 56) & 0xFFFF;
    IntPtr name = Marshal.ReadIntPtr(entry, bufferAt);
    row.Image = name == IntPtr.Zero || nameLength == 0 ? "" : Marshal.PtrToStringUni(name, nameLength / 2);
    row.Id = (int)Marshal.ReadIntPtr(entry, idAt).ToInt64();
    rows.Add(row);
    int next = Marshal.ReadInt32(entry, 0);
    if (next == 0) break;
    offset += next;
   }
   return rows.ToArray();
  } finally { if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer); }
 }
 // ProcessCommandLineInformation (class 60) on a PROCESS_QUERY_LIMITED_INFORMATION handle; "" when it cannot be read.
 public static string CommandLine(int id) {
  IntPtr handle = IntPtr.Zero, buffer = IntPtr.Zero;
  try {
   handle = OpenProcess(0x1000, false, id);
   if (handle == IntPtr.Zero) return "";
   int length;
   NtQueryInformationProcess(handle, 60, IntPtr.Zero, 0, out length);
   if (length <= 0) return "";
   buffer = Marshal.AllocHGlobal(length);
   if (NtQueryInformationProcess(handle, 60, buffer, length, out length) != 0) return "";
   int textLength = Marshal.ReadInt16(buffer, 0) & 0xFFFF;
   IntPtr text = Marshal.ReadIntPtr(buffer, IntPtr.Size);
   return text == IntPtr.Zero || textLength == 0 ? "" : Marshal.PtrToStringUni(text, textLength / 2);
  } catch { return ""; }
  finally {
   if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
   if (handle != IntPtr.Zero) CloseHandle(handle);
  }
 }
}
'@
# When the helper cannot run here, the listeners still come back, with .NET
# names and no command line or create time (which also keeps Stop disabled).
$scan=$true
try { Add-Type -TypeDefinition $native } catch { $scan=$false }
$names=@{};$created=@{}
if($scan){try{foreach($r in [LauncherScan]::Processes()){
 $names[$r.Id]=if($r.Id -eq 0){'System Idle Process'}else{[IO.Path]::GetFileNameWithoutExtension($r.Image)}
 # FILETIME has 100 ns ticks; cut to whole microseconds so the text is the one WMI's CreationDate gave.
 $created[$r.Id]=if($r.CreateTime -gt 0){$t=[DateTime]::FromFileTimeUtc($r.CreateTime);$t.AddTicks(-($t.Ticks % 10)).ToString('o')}else{''}
}}catch{$scan=$false;$names=@{};$created=@{}}}
if(-not $scan){foreach($p in [Diagnostics.Process]::GetProcesses()){$names[[int]$p.Id]=$p.ProcessName}}
$commands=@{}
$services=@{};foreach($s in @(Get-CimInstance Win32_Service -Property ProcessId,Name,DisplayName -ErrorAction SilentlyContinue)){if($s.ProcessId -gt 0){$services[[int]$s.ProcessId]=@($services[[int]$s.ProcessId])+"$($s.DisplayName) ($($s.Name))"}}
$protected=@('system','idle','svchost','services','lsass','csrss','wininit','winlogon','smss','dwm','fontdrvhost','explorer','searchindexer','spoolsv','msmpeng','wudfhost','audiodg','taskhostw','sihost','ctfmon','runtimebroker','registry','secure system','memory compression')
$rows=@(foreach($c in @(Get-NetTCPConnection -State Listen)){
 $id=[int]$c.OwningProcess
 $name=if($names.ContainsKey($id)){$names[$id]}else{'unknown'}
 if($scan -and -not $commands.ContainsKey($id)){$commands[$id]=[LauncherScan]::CommandLine($id)}
 [pscustomobject]@{port=[int]$c.LocalPort;address=[string]$c.LocalAddress;pid=$id;name=$name;command=[string]$commands[$id];created=[string]$created[$id];service=($services[$id] -join ', ');protected=($id -le 4 -or $protected -contains $name.ToLower())}
})
ConvertTo-Json -InputObject $rows -Depth 5 -Compress
