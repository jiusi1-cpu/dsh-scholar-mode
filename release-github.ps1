param(
    [Parameter(Mandatory = $true)]
    [string]$AssetsDirectory,
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$')]
    [string]$Account
)

$ErrorActionPreference = 'Stop'
$expectedAccount = $Account
$repository = "$expectedAccount/dsh-scholar-mode"
$tag = 'v1.9.0'
$archiveName = "dsh-scholar-mode-$tag-release.zip"
$assets = (Resolve-Path -LiteralPath $AssetsDirectory).Path
$archive = Join-Path $assets $archiveName
$checksums = Join-Path $assets 'SHA256SUMS.txt'
$releaseNotes = Join-Path $PSScriptRoot 'RELEASE_NOTES.md'
foreach ($file in @($archive, $checksums, $releaseNotes)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing release file $file" }
}
$match = Get-Content -LiteralPath $checksums | Where-Object {
    $_ -match ('^[a-fA-F0-9]{64} [ *]' + [regex]::Escape($archiveName) + '$')
}
if (@($match).Count -ne 1 -or $match.Substring(0, 64) -ne (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash) {
    throw 'The release asset does not match SHA256SUMS.txt.'
}

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed with exit code $LASTEXITCODE." }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $activeAccount = Invoke-Checked gh @('api', 'user', '--jq', '.login')
    if ($activeAccount -ne $expectedAccount) { throw "Active GitHub account must be $expectedAccount." }
    if (!(Test-Path -LiteralPath '.git')) {
        $authorEmail = '{0}@{1}' -f 'scholar-mode', 'users.noreply.github.com'
        Invoke-Checked git @('init', '-b', 'main')
        Invoke-Checked git @('add', '.')
        Invoke-Checked git @('-c', 'user.name=Scholar Mode', '-c', "user.email=$authorEmail",
            'commit', '-m', 'Release dsh-scholar-mode v1.9.0')
        Invoke-Checked git @('tag', $tag)
    }
    if ((Invoke-Checked git @('status', '--porcelain')) -or
        (Invoke-Checked git @('branch', '--show-current')) -ne 'main' -or
        (Invoke-Checked git @('rev-list', '--count', 'HEAD')) -ne '1' -or
        (Invoke-Checked git @('rev-parse', 'HEAD')) -ne (Invoke-Checked git @('rev-list', '-n', '1', $tag))) {
        throw 'Run from the clean v1.9.0 source tree with its single main commit and matching tag.'
    }
    $python = Get-Command python -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$python) { throw 'Python 3 is required for the pre-publication audit.' }
    Invoke-Checked $python.Source @('tools/scan-release.py', '.', $archive)

    $origin = @(Invoke-Checked git @('remote')) -contains 'origin'
    if ($origin) {
        $url = Invoke-Checked git @('remote', 'get-url', 'origin')
        if ($url.TrimEnd('/') -notin @("https://github.com/$repository", "https://github.com/$repository.git")) {
            throw 'The existing origin does not match the authorized repository.'
        }
    } else {
        # gh fails without creating or overwriting a repository if the name is already taken.
        Invoke-Checked gh @('repo', 'create', $repository, '--public', '--source', '.', '--remote', 'origin')
    }
    $remote = Invoke-Checked gh @('repo', 'view', $repository, '--json', 'visibility', '--jq', '.visibility')
    if ($remote -ne 'PUBLIC') { throw 'The authorized repository must be public.' }
    Invoke-Checked git @('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
        'push', '--atomic', '-u', 'origin', 'main', $tag)
    Invoke-Checked gh @('release', 'create', $tag, $archive, $checksums,
        '--repo', $repository, '--verify-tag', '--title', 'Scholar Mode v1.9.0', '--notes-file', $releaseNotes)
    Invoke-Checked gh @('release', 'view', $tag, '--repo', $repository, '--json', 'url,assets')
} finally {
    Pop-Location
}
