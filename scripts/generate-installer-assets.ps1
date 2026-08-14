Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$outputRoot = Join-Path $projectRoot "src-tauri\installer"
New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null

function New-BrandBitmap {
  param([int]$Width, [int]$Height, [string]$Path, [bool]$Wide)

  $bitmap = New-Object System.Drawing.Bitmap $Width, $Height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
  $dark = [System.Drawing.Color]::FromArgb(35, 39, 47)
  $cyan = [System.Drawing.Color]::FromArgb(88, 196, 220)
  $white = [System.Drawing.Color]::FromArgb(248, 250, 252)
  $muted = [System.Drawing.Color]::FromArgb(185, 194, 208)
  $graphics.Clear($dark)

  if ($Wide) {
    if ($Width -le 200) {
      $scale = 22; $x = 8; $titleSize = 9; $smallSize = 6
    } else {
      $scale = 28; $x = 18; $titleSize = 13; $smallSize = 7
    }
    $y = [int](($Height - $scale) / 2)
    $pen = New-Object System.Drawing.Pen $cyan, ([Math]::Max(2, $scale / 10))
    $graphics.DrawArc($pen, $x + [int]($scale * .24), $y, [int]($scale * .52), [int]($scale * .58), 180, 180)
    $graphics.DrawRectangle($pen, $x, $y + [int]($scale * .36), $scale, [int]($scale * .58))
    $titleFont = New-Object System.Drawing.Font "Segoe UI Semibold", $titleSize
    $smallFont = New-Object System.Drawing.Font "Segoe UI", $smallSize
    $graphics.DrawString("Wallet Segura", $titleFont, (New-Object System.Drawing.SolidBrush $white), ($x + $scale + 13), ([int]($Height * .16)))
    $graphics.DrawString("Credenciales protegidas", $smallFont, (New-Object System.Drawing.SolidBrush $muted), ($x + $scale + 14), ([int]($Height * .55)))
    $pen.Dispose(); $titleFont.Dispose(); $smallFont.Dispose()
  } else {
    $scale = [int]([Math]::Min($Width * .54, $Height * .38))
    $x = [int](($Width - $scale) / 2)
    $y = [int]($Height * .15)
    $pen = New-Object System.Drawing.Pen $cyan, ([Math]::Max(4, $scale / 12))
    $graphics.DrawArc($pen, $x + [int]($scale * .24), $y, [int]($scale * .52), [int]($scale * .58), 180, 180)
    $graphics.DrawRectangle($pen, $x, $y + [int]($scale * .36), $scale, [int]($scale * .58))
    $titleFont = New-Object System.Drawing.Font "Segoe UI Semibold", ([Math]::Min(22, [Math]::Max(12, [int]($Width * .105))))
    $smallFont = New-Object System.Drawing.Font "Segoe UI", ([Math]::Min(11, [Math]::Max(7, [int]($Width * .052))))
    $titleFormat = New-Object System.Drawing.StringFormat
    $titleFormat.Alignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString("Wallet Segura", $titleFont, (New-Object System.Drawing.SolidBrush $white), (New-Object System.Drawing.RectangleF 0,($y + $scale + 25),$Width,45), $titleFormat)
    $graphics.DrawString("Proteccion empresarial`npara tus credenciales", $smallFont, (New-Object System.Drawing.SolidBrush $muted), (New-Object System.Drawing.RectangleF 8,($y + $scale + 65),($Width - 16),50), $titleFormat)
    $pen.Dispose(); $titleFont.Dispose(); $smallFont.Dispose(); $titleFormat.Dispose()
  }

  $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $graphics.Dispose()
  $bitmap.Dispose()
}

New-BrandBitmap 150 57 (Join-Path $outputRoot "nsis-header.bmp") $true
New-BrandBitmap 164 314 (Join-Path $outputRoot "nsis-sidebar.bmp") $false
New-BrandBitmap 493 58 (Join-Path $outputRoot "wix-banner.bmp") $true
New-BrandBitmap 493 312 (Join-Path $outputRoot "wix-dialog.bmp") $false

Write-Host "Recursos del instalador generados en $outputRoot"
