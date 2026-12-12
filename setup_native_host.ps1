param(
    [string]$ExtensionId = "jhokeboabiohgljekadkofgfameanako"
)

$ErrorActionPreference = "Stop"
$HostName = "com.html_key_saver.host"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BatPath = Join-Path $ScriptDir "native_host.bat"
$ManifestPath = Join-Path $ScriptDir "$HostName.json"

$ExtensionId = $ExtensionId.Trim()
if ($ExtensionId -notmatch "^[a-p]{32}$") {
    Write-Error "Invalid Extension ID '$ExtensionId'. Expected 32 lowercase letters (a-p)."
    exit 1
}

$Manifest = @{
    name            = $HostName
    description     = "Native messaging host for HTML Key Saver extension"
    path            = $BatPath
    type            = "stdio"
    allowed_origins = @("chrome-extension://$ExtensionId/")
} | ConvertTo-Json -Depth 4

Set-Content -Path $ManifestPath -Value $Manifest -Encoding UTF8
Write-Host "Created host manifest: $ManifestPath" -ForegroundColor Green

$RegPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
)

foreach ($RegPath in $RegPaths) {
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestPath
    Write-Host "Registered native host in: $RegPath" -ForegroundColor Green
}

Write-Host "`nSetup complete! Press A + S together on any webpage to save its HTML." -ForegroundColor Yellow
