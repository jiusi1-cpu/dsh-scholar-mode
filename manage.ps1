param(
    [Parameter(Mandatory=$true, Position=0)]
    [ValidateSet('install', 'uninstall')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'

try {
    $desktopRoot = $env:DSH_DESKTOP_APP_DIR
    if (!$desktopRoot) {
        $desktopRoot = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness'
    }
    $resources = Join-Path $desktopRoot 'resources\runtime'
    $dshCommand = $env:DSH_BIN
    if (!$dshCommand) {
        $bundled = Join-Path $resources 'cli\bin\dsh.cmd'
        if (Test-Path -LiteralPath $bundled -PathType Leaf) {
            $dshCommand = $bundled
        } else {
            $onPath = Get-Command dsh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($onPath) { $dshCommand = $onPath.Source }
        }
    }
    if (!$dshCommand) {
        throw 'DeepSeek Harness CLI was not found. Set DSH_BIN to its launcher or install the bundle from the Desktop Plugins panel.'
    }
    $env:PNPM_CONFIG_OFFLINE = 'true'
    $env:PNPM_CONFIG_IGNORE_SCRIPTS = 'true'
    if ($Action -eq 'install') {
        $archive = Join-Path $PSScriptRoot 'dsh-scholar-mode-1.9.0.tgz'
        if (!(Test-Path -LiteralPath $archive -PathType Leaf)) {
            throw 'The plugin archive is missing. Keep the release folder together when copying it.'
        }
        $version = & $dshCommand --version
        if ($LASTEXITCODE -ne 0 -or ($version | Select-Object -Last 1) -ne '0.2.3-alpha.4') {
            throw 'This plugin package requires DeepSeek Harness Desktop 0.2.3-alpha.4.'
        }
        $dependencies = Join-Path $resources 'primary-runtime\dependencies'
        $node = $env:DSH_NODE_BIN
        if (!$node) {
            $bundledNode = Join-Path $dependencies 'node\bin\node.exe'
            if (Test-Path -LiteralPath $bundledNode -PathType Leaf) {
                $node = $bundledNode
            } else {
                $nodeOnPath = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($nodeOnPath) { $node = $nodeOnPath.Source }
            }
        }
        if (!$node) { throw 'The Desktop Node runtime was not found. Set DSH_DESKTOP_APP_DIR or DSH_NODE_BIN.' }
        $bundledPython = Join-Path $dependencies 'python\python.exe'
        if (!$env:SCHOLAR_PYTHON -and (Test-Path -LiteralPath $bundledPython -PathType Leaf)) {
            $env:SCHOLAR_PYTHON = $bundledPython
        }
        $data = $env:DSH_HOME
        if (!$data) { $data = Join-Path $env:USERPROFILE '.dsh' }
        if ($data -eq '~') { $data = $env:USERPROFILE }
        elseif ($data -match '^~[\\/]') { $data = Join-Path $env:USERPROFILE ($data.Substring(2)) }
        $data = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($data)
        if (!(Test-Path -LiteralPath (Join-Path $data 'profiles\desktop\package.json') -PathType Leaf)) {
            throw 'Open DeepSeek Harness Desktop once to initialize the target profile.'
        }
        $privateRuntime = Join-Path $data 'scholar-rag'
        & $node (Join-Path $PSScriptRoot 'plugin\rag\bootstrap.cjs') $privateRuntime
        if ($LASTEXITCODE -ne 0) { throw 'Knowledge engine setup did not complete.' }
        $spec = 'file:' + $archive.Replace('\', '/')
        & $dshCommand plugin --profile desktop add $spec --offline --ignore-scripts
    } else {
        & $dshCommand plugin --profile desktop remove dsh-scholar-mode
    }
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
