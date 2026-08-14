param(
  [string]$ChromePath = "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe"
)

$enterpriseRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $enterpriseRoot
$extensionPath = Join-Path $projectRoot "extension"
$privateKeyPath = Join-Path $enterpriseRoot "keys\wallet-extension-private.pem"

if (-not (Test-Path -LiteralPath $ChromePath)) {
  throw "No se encontró Chrome en: $ChromePath"
}
if (-not (Test-Path -LiteralPath $privateKeyPath)) {
  throw "La clave privada debe recuperarse del almacén secreto corporativo."
}

& $ChromePath --pack-extension=$extensionPath --pack-extension-key=$privateKeyPath
if ($LASTEXITCODE -ne 0) {
  throw "Chrome no pudo generar el paquete CRX."
}

Write-Host "Paquete generado junto a la carpeta extension. Publícalo con el nombre indicado en updates.xml."
