param(
    [Parameter(Mandatory = $true)][string]$QtPrefix,
    [string]$Preset = 'ci'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$env:CMAKE_PREFIX_PATH = $QtPrefix

Push-Location $repoRoot
try {
    cmake --preset $Preset
    if ($LASTEXITCODE) { throw 'cmake configure failed' }
    cmake --build --preset $Preset
    if ($LASTEXITCODE) { throw 'cmake build failed' }
    ctest --preset $Preset --output-on-failure
    if ($LASTEXITCODE) { throw 'ctest failed' }

    $deployQt = Join-Path $QtPrefix 'bin/windeployqt6.exe'
    $apps = @(
        (Join-Path $repoRoot (Join-Path ('build-' + $Preset) (Join-Path 'QtNewsReader' 'QtNewsReader.exe'))),
        (Join-Path $repoRoot (Join-Path ('build-' + $Preset) (Join-Path 'Roguelike' 'RoguelikeMapViewer.exe')))
    )
    foreach ($exe in $apps) {
        if (-not ((Test-Path $exe) -and (Test-Path $deployQt))) { continue }
        & $deployQt --release $exe
        if ($LASTEXITCODE) { throw 'windeployqt failed' }

        $env:PATH = 'C:\Windows\System32;C:\Windows'
        foreach ($var in @('QTDIR', 'QT_PLUGIN_PATH', 'QT_QPA_PLATFORM_PLUGIN_PATH')) {
            Remove-Item ("Env:\" + $var) -ErrorAction SilentlyContinue
        }
        $proc = Start-Process -FilePath $exe -PassThru
        Start-Sleep -Seconds 3
        if ($proc.HasExited) { throw "deployed app exited unexpectedly ($($proc.ExitCode))" }
        "PORTABILITY OK: $($proc.ProcessName) clean-env startup verified (PID $($proc.Id))"
        Stop-Process -Id $proc.Id -Force
    }
} finally {
    Pop-Location
}
