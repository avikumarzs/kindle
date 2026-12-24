$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverDir = Join-Path $root "server"
$clientDir = Join-Path $root "client"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$serverDir'; npm run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$clientDir'; npm run dev"