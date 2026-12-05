[CmdletBinding()]
param(
    [ValidateNotNullOrEmpty()]
    [string]$RemoteHost = 'omarchy',
    [ValidateRange(1, 2147483647)]
    [int]$Loop,
    [switch]$Quiet
)

function Invoke-BotCheck {
    $failed = $false
    $remoteCommand = 'bash ~/uno-cli/tools/check-bots.sh --once'
    if ($Quiet) { $remoteCommand += ' --quiet' }

    $PSNativeCommandUseErrorActionPreference = $false
    try {
        $ssh = Get-Command ssh -ErrorAction Stop
        & $ssh -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=2 -- $RemoteHost $remoteCommand
        $sshExit = $LASTEXITCODE
        if ($sshExit -ne 0) {
            $failed = $true
            if ($sshExit -eq 255) {
                Write-Output "ERROR: SSH to $RemoteHost failed (exit $sshExit)"
            } else {
                Write-Output "ERROR: Remote check on $RemoteHost failed (exit $sshExit)"
            }
        }
    } catch {
        Write-Output "ERROR: Could not run SSH to ${RemoteHost}: $_"
        $failed = $true
    }

    $count = 0
    try {
        $nodes = Get-CimInstance -ClassName Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop
        $now = Get-Date
        foreach ($node in $nodes) {
            if ($node.CommandLine -notmatch '(?:^|[\s"\\/])uno\.js(?=$|[\s"])') { continue }
            $count++
            if ($node.CommandLine -match '(?:^|\s)--user\s+(?:"([^"]+)"|(\S+))') {
                $name = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
            } else {
                $name = '<unknown>'
            }
            if ($name -eq '<unknown>' -or -not $node.CreationDate) {
                Write-Output "ERROR: Windows bot $name PID=$($node.ProcessId): name or start time unavailable"
                $failed = $true
            } elseif (-not $Quiet) {
                $uptime = ($now - $node.CreationDate).ToString('d\.hh\:mm\:ss')
                Write-Output ('WINDOWS {0,-18} PID={1,-7} uptime={2}' -f $name, $node.ProcessId, $uptime)
            }
        }
        if ($count -eq 0) {
            Write-Output 'ERROR: No Windows UNO bot processes found'
            $failed = $true
        }
    } catch {
        Write-Output "ERROR: Could not inspect Windows node processes: $_"
        $failed = $true
    }

    $status = if ($failed) { 'FAILED' } else { 'OK' }
    Write-Output "WATCH SUMMARY $status windows_bots=$count"
    if ($failed) { return 1 }
    return 0
}

do {
    if ($Loop) { Write-Output "`n[$(Get-Date -Format o)]" }
    $exitCode = 1
    Invoke-BotCheck | ForEach-Object {
        if ($_ -is [int]) { $exitCode = $_ } else { Write-Output $_ }
    }
    if ($Loop) { Start-Sleep -Seconds $Loop }
} while ($Loop)
exit $exitCode
