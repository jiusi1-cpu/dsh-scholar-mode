# Scholar Canvas 本地预览引擎

画布在桌面插件内从本地目录加载以下组件。系统字体用于排版，这些预览引擎不包含商业中文字体。Word 或演示文稿中使用的字形在另一台电脑上缺失时，预览使用可用的替代字体。

| 组件 | 版本 | 来源 | 许可证 |
| --- | --- | --- | --- |
| SuperDoc | `@harbour-enterprises/superdoc@1.47.5` | [官方开源代码](https://github.com/superdoc/docx-editor/tree/v1) · [固定版本 npm](https://www.npmjs.com/package/@harbour-enterprises/superdoc/v/1.47.5) | AGPL-3.0 |
| docx-preview | `0.4.1` | [官方源代码](https://github.com/VolodymyrBaydalka/docxjs) | Apache-2.0 |
| JSZip | `3.10.2` | [官方源代码](https://github.com/Stuk/jszip) | MIT 或 GPL-3.0 |
| Univer Sheets | `@univerjs/presets@1.6.3` 和 `@univerjs/preset-sheets-core@1.6.3` | [官方源代码](https://github.com/dream-num/univer) | Apache-2.0，依赖见 `univer.THIRD-PARTY.txt` |
| PDF.js | `pdfjs-dist@6.5.438` | [官方源代码](https://github.com/mozilla/pdf.js) | Apache-2.0，辅助文件许可证随文件分发 |
| perfect-freehand | `1.2.3` | [官方源代码](https://github.com/steveruizok/perfect-freehand) | MIT |

`superdoc.js` 和 `superdoc.css` 来自固定版本 npm 发布包。`superdoc.min.js.map` 携带这份浏览器构建对应的原始源码。插件关闭了 SuperDoc 遥测，使用本机字体，并通过独立本地文件接口保存修订副本。运行时采用开源 1.x 分支。

`docx-preview.mjs` 使用 esbuild 将发布包的 ESM 文件和 JSZip 打成一个离线模块。`univer.mjs` 和 `univer.css` 使用 esbuild 打包 `univer-entry.mjs` 与官方 Sheets 核心预设。PDF.js 使用同版本的 Legacy ESM、工作线程、本地字库、CMap 与 WASM。`perfect-freehand.mjs` 是 npm 发布包自包含的 ESM 构建，由每页的 SVG 标注层加载。
