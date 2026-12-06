# 第三方许可与对应源码

本项目的原创插件代码、安装脚本和文档采用 [MIT](LICENSE)。带 SuperDoc 分发的集成版本整体遵循 [GNU AGPL v3.0](LICENSE-AGPL-3.0)。各第三方组件保留原有版权及许可。DeepSeek Harness 桌面端由用户从官方获取。

## SuperDoc 的对应源码

安装包内 `superdoc.js`、`superdoc.css`、`superdoc.min.js.map` 与 npm `@harbour-enterprises/superdoc@1.47.5` 的 `dist/superdoc.min.js`、`dist/style.css`、`dist/superdoc.min.js.map` 逐字节一致。本插件通过公开接口加载该构建，未改写上游构建文件。

- [官方 1.47.5 发布提交](https://github.com/superdoc/docx-editor/commit/dff05139b7e5505ef0c6a8c7662f6572754543c2)
- [该提交的完整源码 TGZ，由上游 GitHub 免费提供](https://codeload.github.com/superdoc/docx-editor/tar.gz/dff05139b7e5505ef0c6a8c7662f6572754543c2)
- 源码 TGZ 实测 SHA-256 为 `f7b7699e532ac55272267d1db2058e3e854d7de3e7d30b46caff3660e0fd4d54`。
- [原始 npm 发布包](https://registry.npmjs.org/@harbour-enterprises/superdoc/-/superdoc-1.47.5.tgz)

上游归档包含源码、Vite 构建配置、工作区配置和 `pnpm-lock.yaml`。源码映射的 1,768 个上游源文件已与该归档逐字节比对，另外 73 个映射项来自仓内 SVG 等资源的构建转换。源码映射随发行包附带。重建时在上游源码根目录使用其指定的 pnpm 10.25.0，执行以下命令。插件打包使用 `packages/superdoc/dist/superdoc.min.js`、`style.css` 和 `superdoc.min.js.map`。

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm run build:superdoc
```

在同一个 Release 页面提供本插件 v1.9.0 标签的免费源码下载、便携 ZIP 和此处的上游对应源码地址。源码树应保留插件原始 JS、CSS、Python、依赖版本、构建与安装脚本。发布者负责保持下载可用。参见 [AGPL v3.0 第 6 条](https://www.gnu.org/licenses/agpl-3.0.en.html#section6)。

## 包内前端依赖

| 组件 | 版本 | 许可及组件源码 |
| --- | --- | --- |
| SuperDoc | 1.47.5 | AGPL-3.0，见上节和 `canvas/vendor/superdoc.LICENSE` |
| force-graph | 1.52.1 | MIT，[源码](https://github.com/vasturiano/force-graph)，依赖署名见 `studio/force-graph.NOTICES` |
| jsdiff（npm `diff`） | 9.0.0 | BSD-3-Clause，[源码](https://github.com/kpdecker/jsdiff) |
| perfect-freehand | 1.2.3 | MIT，[源码](https://github.com/steveruizok/perfect-freehand) |
| PDF.js | 6.5.438 | Apache-2.0，[源码](https://github.com/mozilla/pdf.js)，字库、CMap、ICC 和 WASM 许可随相应资源分发 |
| docx-preview | 0.4.1 | Apache-2.0，[源码](https://github.com/VolodymyrBaydalka/docxjs) |
| JSZip | 3.10.2 | MIT 或 GPL-3.0，本项目选用 MIT，[源码](https://github.com/Stuk/jszip) |
| Univer Sheets | 1.6.3 | Apache-2.0，[源码](https://github.com/dream-num/univer)，依赖署名见 `canvas/vendor/univer.THIRD-PARTY.txt` |

表中的路径相对插件目录。发行包中的原始许可正文、依赖署名及辅助资源说明随目录一起保留。

## 首次安装下载的 Python 依赖

以下组件由安装脚本下载安装到独立本地环境，便携包不含 wheel、模型权重或目标电脑的运行目录。固定安装版本见 `rag/requirements.txt`。

| 组件 | 许可证及组件源码 |
| --- | --- |
| LightRAG 1.5.8 | MIT，[项目](https://github.com/HKUDS/LightRAG) |
| FastEmbed 0.9.1 | Apache-2.0，[项目](https://github.com/qdrant/fastembed) |
| RapidOCRPDF 0.4.0 | Apache-2.0，[项目](https://github.com/RapidAI/RapidOCRPDF)，其 PyMuPDF 依赖为 AGPL-3.0 或 Artifex 商业许可，[许可说明](https://pymupdf.readthedocs.io/en/latest/about.html#license) |
| RapidOCR 2.1.0 | Apache-2.0，[项目](https://github.com/RapidAI/RapidOCR)，推理资源遵循[上游模型许可](https://github.com/RapidAI/RapidOCR/blob/main/python/MODEL_LICENSES.md) |
| python-docx 1.2.0 | MIT，[项目](https://github.com/python-openxml/python-docx) |
| python-pptx 1.0.2 | MIT，[项目](https://github.com/scanny/python-pptx) |
| openpyxl 3.1.5 | MIT，[项目](https://pypi.org/project/openpyxl/3.1.5/) |
| olefile 0.47 | BSD-2-Clause，[项目](https://github.com/decalage2/olefile) |
| portalocker 4.4.2 | BSD-3-Clause，[项目](https://github.com/wolph/portalocker) |
| pywin32 311 | Python Software Foundation License，[项目](https://github.com/mhammond/pywin32) |
