param([switch]$Confirm)

$ErrorActionPreference = 'Stop'
$startup = [Environment]::GetFolderPath('Startup')
if (-not $startup) {
    throw 'Could not resolve the current user Startup folder.'
}

$bots = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match '(?:^|[\s"\\/])uno\.js(?=$|[\s"])' })
$shortcuts = @(Get-ChildItem -LiteralPath $startup -Filter 'UnoBot-*.lnk' -File)

if ($Confirm) {
    Write-Output 'Retiring Windows UNO bots:'
} else {
    Write-Output 'Dry run. No changes will be made without -Confirm.'
}

foreach ($bot in $bots) {
    $name = '(unknown)'
    if ($bot.CommandLine -match '(?:^|\s)--user(?:\s+|=)(?:"([^"]+)"|([^\s"]+))') {
        $name = $Matches[1] + $Matches[2]
    }
    Write-Output "  Stop $name (PID $($bot.ProcessId))"
    if ($Confirm) {
        $current = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $($bot.ProcessId)"
        if ($current -and $current.CreationDate -eq $bot.CreationDate -and
            $current.Name -eq $bot.Name -and $current.CommandLine -eq $bot.CommandLine) {
            Stop-Process -Id $bot.ProcessId
        } else {
            Write-Warning "PID $($bot.ProcessId) exited or changed; skipping."
        }
    }
}

foreach ($shortcut in $shortcuts) {
    Write-Output "  Remove $($shortcut.FullName)"
    if ($Confirm) {
        Remove-Item -LiteralPath $shortcut.FullName
    }
}

if (-not $bots.Count -and -not $shortcuts.Count) {
    Write-Output '  No matching processes or Startup shortcuts.'
}
