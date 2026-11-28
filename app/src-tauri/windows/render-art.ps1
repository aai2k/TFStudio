# Render the installer artwork at double the normal wizard size for scaled displays.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Write-WizardBitmap($name, $width, $height, $paint) {
    $bitmap = [System.Drawing.Bitmap]::new($width, $height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $canvas = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $canvas.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $canvas.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
        & $paint $canvas
        $bitmap.Save((Join-Path $PSScriptRoot $name), [System.Drawing.Imaging.ImageFormat]::Bmp)
    } finally {
        $canvas.Dispose()
        $bitmap.Dispose()
    }
}

function Draw-BrandImage($canvas, $source, $x, $y, $width, $height) {
    $image = [System.Drawing.Image]::FromFile((Join-Path $PSScriptRoot $source))
    try {
        $canvas.DrawImage($image, [System.Drawing.Rectangle]::new($x, $y, $width, $height))
    } finally {
        $image.Dispose()
    }
}

Write-WizardBitmap 'header.bmp' 150 57 {
    param($canvas)
    $canvas.Clear([System.Drawing.Color]::White)
    Draw-BrandImage $canvas '../../../assets/banner-on-light.png' 3 10 144 38
}

Write-WizardBitmap 'splash-banner.bmp' 960 248 {
    param($canvas)
    $bounds = [System.Drawing.Rectangle]::new(0, 0, 960, 248)
    $splash = [System.Drawing.Image]::FromFile((Join-Path $PSScriptRoot '../../../assets/splash.png'))
    try {
        $canvas.Clear([System.Drawing.Color]::FromArgb(4, 10, 25))
        $canvas.DrawImage($splash, $bounds, 0, 440, 3072, 794, [System.Drawing.GraphicsUnit]::Pixel)
    } finally {
        $splash.Dispose()
    }
    $shadow = [System.Drawing.Drawing2D.LinearGradientBrush]::new($bounds,
        [System.Drawing.Color]::FromArgb(177, 4, 10, 25),
        [System.Drawing.Color]::FromArgb(0, 4, 10, 25), 0.0)
    try {
        $canvas.FillRectangle($shadow, $bounds)
    } finally {
        $shadow.Dispose()
    }
    Draw-BrandImage $canvas '../../../assets/banner-on-dark.png' 20 78 350 92
}
