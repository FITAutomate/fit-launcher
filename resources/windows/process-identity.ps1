# Dot-sourced by snapshot.ps1 and stop-port.ps1, so the scan and Stop agree on
# which processes are protected and on the created text of a process.
$ProtectedNames=@('system','idle','svchost','services','lsass','csrss','wininit','winlogon','smss','dwm','fontdrvhost','explorer','searchindexer','spoolsv','msmpeng','wudfhost','audiodg','taskhostw','sihost','ctfmon','runtimebroker','registry','secure system','memory compression')
# FILETIME has 100 ns ticks; cut to whole microseconds so the text is the one WMI's CreationDate gave.
function ConvertTo-CreatedText([long]$FileTime){
 if($FileTime -le 0){return ''}
 $t=[DateTime]::FromFileTimeUtc($FileTime)
 $t.AddTicks(-($t.Ticks % 10)).ToString('o')
}
