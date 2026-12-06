# 学者办公模式 v1.9.0 部署说明

本文可直接交给负责部署的 AI Agent。目标是在 **Windows 11 x64** 上启动一套独立的 **DeepSeek Harness Desktop 0.2.3-alpha.4**，安装 **`dsh-scholar-mode` v1.9.0**，并验收模型对话、资料库、知识星图和文档画布。

## 1. 固定版本与下载

| 项目 | 版本与入口 |
| --- | --- |
| 学者办公插件 | [v1.9.0 正式发布](https://github.com/jiusi1-cpu/dsh-scholar-mode/releases/tag/v1.9.0) |
| 插件便携包 | [dsh-scholar-mode-v1.9.0-release.zip](https://github.com/jiusi1-cpu/dsh-scholar-mode/releases/download/v1.9.0/dsh-scholar-mode-v1.9.0-release.zip) |
| 插件校验值 | [SHA256SUMS.txt](https://github.com/jiusi1-cpu/dsh-scholar-mode/releases/download/v1.9.0/SHA256SUMS.txt) |
| 官方桌面宿主 | [DeepSeek Harness Desktop 0.2.3-alpha.4 Windows x64](https://download.deepseek.com/dsh-desk/bin/win-x64/develop/deepseek-harness-0.2.3-alpha.4-win-x64.exe) |
| 官方版本来源 | [Windows x64 更新清单](https://download.deepseek.com/dsh-desk/feeds/win-x64/develop.yml) · [上游版本说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.4) |

插件安装脚本会检查宿主 CLI 的精确版本 `0.2.3-alpha.4`。保留这组版本用于本次部署和验收。宿主升级需要重新验证兼容性。

运行下载内容前，用 Windows PowerShell 检查两个文件的 SHA-256，并检查官方安装程序的 Authenticode 签名。签名应为 `Valid`，发布者为 Hangzhou DeepSeek Artificial Intelligence Co., Ltd.。

| 文件 | 已验证的 SHA-256 |
| --- | --- |
| `dsh-scholar-mode-v1.9.0-release.zip` | `050caf5fb675962f243532bd930fd3e90830e23a0c0e49d995f2b9dc95a19e81` |
| `deepseek-harness-0.2.3-alpha.4-win-x64.exe` | `0d5aea6c6e1728f994a39a0ecee14d715b8077a614c7aeccc919c2c794c8d706` |

```powershell
$expectedHashes = @{
    'dsh-scholar-mode-v1.9.0-release.zip' = '050caf5fb675962f243532bd930fd3e90830e23a0c0e49d995f2b9dc95a19e81'
    'deepseek-harness-0.2.3-alpha.4-win-x64.exe' = '0d5aea6c6e1728f994a39a0ecee14d715b8077a614c7aeccc919c2c794c8d706'
}
foreach ($item in $expectedHashes.GetEnumerator()) {
    $actualHash = (Get-FileHash -LiteralPath $item.Key -Algorithm SHA256).Hash
    if ($actualHash -ne $item.Value) { throw "SHA-256 mismatch: $($item.Key)" }
}
$signature = Get-AuthenticodeSignature -LiteralPath '.\deepseek-harness-0.2.3-alpha.4-win-x64.exe'
if ($signature.Status -ne 'Valid' -or
    $signature.SignerCertificate.Subject -notlike '*Hangzhou DeepSeek Artificial Intelligence Co., Ltd.*') {
    throw 'The official Windows installer signature did not match.'
}
Write-Output 'Both hashes and the installer signature are verified.'
```

宿主自带 Node.js、pnpm 和适用的 Python 运行环境。Windows 自带 PowerShell 5.1 可执行本说明中的命令。首次建立知识库环境需要下载 Python 依赖和向量模型，或者准备匹配的离线缓存。下载并安装插件无需 GitHub 账号。

## 2. 保护目标电脑上的现有环境

- 先只读确认现有 Harness 的版本、程序目录、数据目录及运行状态。保留现有进程、插件、凭据、工作台和用户文件。部署过程中仅操作新实例。
- 为新实例使用单独的程序目录、`DSH_HOME`、Electron `--user-data-dir`、临时目录和 pnpm 缓存。通过独立启动脚本进入。这些环境变量只设置在本次 PowerShell 进程和其子进程里。
- 在已有 Harness 的电脑上，将兼容版本的官方应用目录复制到新实例的程序目录。也可从签名已核验的安装包解出官方应用目录。官方安装程序可能改写同一 Windows 用户下的应用注册，已有实例时应保留其安装记录。
- 模型密钥由目标电脑的用户通过插件界面保存。将源码、文档、日志或故障信息交给第三方前，移除密钥、授权信息和私人资料。将用户文件交给模型服务处理前，确认该服务商和资料使用范围已经获准。

## 3. 准备独立目录

建议在目标电脑上选用 `%LOCALAPPDATA%\DSH-Scholar-1.9.0` 或用户有权限的独立目录。保留目标目录原有内容。遇到同名的未知实例，可选择新的目录。

```text
DSH-Scholar-1.9.0/
  Manage-Scholar.ps1
  app/
    DeepSeek Harness.exe
    resources/runtime/cli/bin/dsh.cmd
  release/
    dsh-scholar-mode-v1.9.0-release/
      install.bat
      uninstall.bat
      dsh-scholar-mode-1.9.0.tgz
      plugin/
  state/                    # 启动后生成，Harness 数据与插件目录
  electron-profile/         # 独立的 Electron 窗口数据
  os/                       # 临时目录、AppData 和本任务的 pnpm 缓存
```

1. **准备 `app/`。** 在没有旧安装的电脑上，可安装经验证的官方宿主。若安装器提供自动启动选项，先关闭该选项。随后把完整官方应用目录复制到 `app/`。如已有精确版本的官方桌面，直接复制其应用目录。保留完整 `resources` 目录以及 EXE 同目录的文件。全局 `dsh` 注册为可选项。
2. **可选的无安装器提取方式。** 如果目标电脑有审批通过的 7-Zip，可将签名已验证的官方 EXE 解包到本次部署暂存目录，再将其中的 `$PLUGINSDIR\app-64.7z` 解压到空的 `app/`。只有同时找到 `DeepSeek Harness.exe` 和 `resources\runtime\cli\bin\dsh.cmd` 才继续。
3. **完整解压插件 ZIP。** 将整个便携包解压到 `release/`。保留解压后的插件目录和 `dsh-scholar-mode-1.9.0.tgz` 在固定的可读路径。安装会在目标桌面配置中保留对本地 TGZ 的引用。

例如，确认 ZIP 已下载并校验后，可用以下命令解压。此示例假定 PowerShell 当前目录包含 ZIP，且目标 `release/` 尚未解压同名内容。

```powershell
$scholarRoot = Join-Path $env:LOCALAPPDATA 'DSH-Scholar-1.9.0'
$scholarRelease = Join-Path $scholarRoot 'release'
New-Item -ItemType Directory -Path $scholarRelease -Force | Out-Null
Expand-Archive -LiteralPath '.\dsh-scholar-mode-v1.9.0-release.zip' -DestinationPath $scholarRelease
```

## 4. 初始化、安装和启动

把以下脚本保存为新实例目录下的 `Manage-Scholar.ps1`。通过 `powershell.exe -File` 运行，使环境隔离随进程结束。日常启动、安装及卸载都使用这份脚本定位同一个实例。

```powershell
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('start','install','uninstall')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$scholarRoot = $PSScriptRoot
$desktopDirectory = Join-Path $scholarRoot 'app'
$desktopExecutable = Join-Path $desktopDirectory 'DeepSeek Harness.exe'
$desktopCli = Join-Path $desktopDirectory 'resources\runtime\cli\bin\dsh.cmd'
$releaseDirectory = Join-Path $scholarRoot 'release\dsh-scholar-mode-v1.9.0-release'
$electronProfile = Join-Path $scholarRoot 'electron-profile'

foreach ($path in @($desktopExecutable, $desktopCli)) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Missing official DeepSeek Harness Desktop file: $path"
    }
}

Get-ChildItem Env: | Where-Object Name -Match '^(DSH_|ELECTRON_)' | ForEach-Object {
    [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
}
foreach ($name in @('NODE_OPTIONS','NODE_PATH','SCHOLAR_RAG_RUNTIME','SCHOLAR_PYTHON',
        'DEEPSEEK_API_KEY','OPENAI_API_KEY','OPENDESIGN_API_KEY')) {
    [Environment]::SetEnvironmentVariable($name, $null, 'Process')
}

$env:DSH_HOME = Join-Path $scholarRoot 'state'
$env:DSH_DESKTOP_APP_DIR = $desktopDirectory
$env:DSH_BIN = $desktopCli
$env:APPDATA = Join-Path $scholarRoot 'os\roaming'
$env:LOCALAPPDATA = Join-Path $scholarRoot 'os\local'
$env:TEMP = Join-Path $scholarRoot 'os\temp'
$env:TMP = $env:TEMP
$env:PNPM_CONFIG_STORE_DIR = Join-Path $scholarRoot 'os\pnpm-store'
$env:DSH_SCHOLAR_NO_PAUSE = '1'

foreach ($directory in @($env:DSH_HOME, $electronProfile, $env:APPDATA,
        $env:LOCALAPPDATA, $env:TEMP, $env:PNPM_CONFIG_STORE_DIR)) {
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
}

if ($Action -eq 'start') {
    $desktopArguments = '--user-data-dir="{0}"' -f $electronProfile
    Start-Process -FilePath $desktopExecutable -ArgumentList $desktopArguments `
        -WorkingDirectory $scholarRoot -WindowStyle Normal
    exit 0
}

$profileManifest = Join-Path $env:DSH_HOME 'profiles\desktop\package.json'
if (!(Test-Path -LiteralPath $profileManifest -PathType Leaf)) {
    throw 'Start this isolated desktop once with this script, then quit it.'
}
$batch = Join-Path $releaseDirectory ($Action + '.bat')
if (!(Test-Path -LiteralPath $batch -PathType Leaf)) {
    throw 'Extract the complete v1.9.0 release ZIP under release/.'
}
& $batch
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$manifest = Get-Content -LiteralPath $profileManifest -Raw | ConvertFrom-Json
$dependency = $manifest.dependencies.'dsh-scholar-mode'
if ($Action -eq 'install') {
    if ($dependency -notmatch 'dsh-scholar-mode-1\.9\.0\.tgz$') {
        throw 'The isolated profile did not register v1.9.0.'
    }
    if (!(Test-Path -LiteralPath (Join-Path $env:DSH_HOME 'scholar-rag\ready.json'))) {
        throw 'The knowledge engine did not finish its setup.'
    }
} elseif ($dependency) {
    throw 'The plugin is still present in the isolated profile.'
}
Write-Output "Scholar Mode $Action complete."
```

在独立实例目录内按顺序执行。第 1 次启动后等待 `state\profiles\desktop\package.json` 出现，然后从该独立桌面的菜单或托盘图标正常退出。只退出本次启动的窗口。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Manage-Scholar.ps1 start
# After initialization, quit this isolated desktop from its app menu.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Manage-Scholar.ps1 install
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Manage-Scholar.ps1 start
```

第 2 条命令退出码为 `0` 且显示 `Scholar Mode install complete.` 后再启动。启动后打开插件管理，核对 `dsh-scholar-mode` v1.9.0 已启用。为用户保留一个指向本脚本 `start` 操作的桌面快捷方式，以便每次进入同一独立实例。

## 5. 配置模型与办公工作区

1. 打开左下角「管理员设置 → 模型与接口配置」。
2. 按部署方提供的信息选择服务商、填写接口地址和模型名，由用户在密钥输入框填写 API Key。图谱抽取和视觉模型可以留空，沿用主模型。
3. 点「测试连通性」确认成功并显示耗时，再点「保存并全局同步」。在主工作台发一条普通消息，确认收到真实回复。扫描件的本地识图与模型服务的视觉能力属于不同环节。需要视觉能力时使用支持图片输入的模型。
4. 确认出现「日常办公工作台」。默认目录为 `state\scholar-workspace\日常办公工作台`，下方应有 `01_个人资料库`、`02_常用模板`、`03_待处理文件`、`04_AI成品输出`。使用合成文档验收，测试通过后再导入正式资料。

密钥写入目标实例的原生凭据存储。旧实例的模型如果由 `DSH_HOME\cordis.patch.yml` 或启动参数固定，配置面板可能允许探活而拒绝保存。优先核对是否从正确的独立脚本进入。需要修改旧实例的覆盖项时，先取得该实例管理员授权。

## 6. 部署验收

| 检查 | 通过条件 |
| --- | --- |
| 隔离与版本 | 插件为 v1.9.0，官方宿主为 0.2.3-alpha.4。新实例从独立脚本启动，原实例的进程、配置和资料保持原状。 |
| 办公工作台 | 新对话显示四个任务入口。选择一个任务会出现相应标签和提示，取消后恢复。实测模型能回复。 |
| 资料库与星图 | 导入一份合成资料，等待入库，打开内置「知识星图」。对样稿的一条事实提问，核对引用文件名及原话证据。 |
| 右侧文档画布 | 用合成 DOCX 或 PPTX 选择一小处修改。先预览并取消，确认原件未变。再次预览并确认后生成新版本，核对圈外文字和其他页面保持完整。 |
| 停用与恢复 | 在插件管理中停用，验证原生界面恢复。旧会话保留记录，新会话使用原生指令。重新启用后办公界面恢复。 |

验收记录应写明操作系统、宿主版本、插件版本、启动脚本位置、各项通过情况和实际阻塞。用摘要记录模型测试，密钥、完整环境变量和私人测试资料留在目标电脑。

## 7. 常见阻塞与回退

| 表现 | 检查方式 |
| --- | --- |
| 找不到桌面 CLI 或提示版本不对 | 核对 `app\resources\runtime\cli\bin\dsh.cmd` 与同目录官方桌面的版本。使用该实例捆绑的 CLI。 |
| 提示目标 profile 尚未初始化 | 用同一脚本运行 `start`，确认独立的 `state\profiles\desktop\package.json` 生成，正常退出该桌面后重试。 |
| 首次安装停在下载依赖或向量模型 | 先确认目标实例日志和网络。离线安装需准备同系统、架构与 Python 版本的 wheel 仓库和向量缓存。 [离线依赖说明](./plugin/rag/README.md) |
| 插件页报本地安装包找不到 | 恢复原解压位置的 TGZ，或在目标实例退出后，从新的固定解压路径重新安装。 |
| 模型测试失败 | 核对接口地址、模型名、密钥权限与服务余额。用户可通过面板重新填写，无需把密钥发给 Agent。 |
| 划圈预览旧版 Word 或重新导出源稿 PDF 失败 | 检查本机支持的 Word、WPS 或 LibreOffice 转换路径。用 DOCX、PPTX 和文字 PDF 分别验收基本功能。 |

需要暂时停用时，在目标桌面的插件管理中关闭插件。需要卸载时，先退出本次部署的独立桌面，再运行以下命令。卸载保留工作区、资料、索引和运行环境。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Manage-Scholar.ps1 uninstall
```

在另一台电脑部署时，可以转发本说明与固定 Release。若从其他 GitHub 仓库交接，请保留原发行包的校验值及第三方许可。 [第三方许可与对应源码](./THIRD_PARTY_LICENSES.md)

## 发给部署 Agent 的任务文本

> 请按本文把 `dsh-scholar-mode` v1.9.0 安装到 Windows 11 x64 的独立 DeepSeek Harness Desktop 0.2.3-alpha.4。先核对官方签名和两个下载包的校验值，再在独立目录内完成初始化、安装与启动。保留原有实例、配置、数据和进程。由我在目标实例的模型设置页输入密钥。用合成资料实测模型、资料库、星图、画布和插件停用，最后报告版本、启动入口、逐项验收结果和实际阻塞。
