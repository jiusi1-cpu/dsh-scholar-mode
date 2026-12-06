# 个人资料库引擎

插件启动进程以前，通过 `node bootstrap.cjs <独立运行目录>` 准备 Python 环境。脚本优先使用本机 uv，其次使用 Python 3.11 或更新版本的 venv。可通过 `SCHOLAR_UV` 或 `SCHOLAR_PYTHON` 指定可执行文件位置。虚拟环境、安装缓存、模型、分词器和就绪标记都位于独立运行目录。

全新环境默认下载依赖和向量模型。离线安装时，提前用与目标系统、架构及 Python 版本匹配的解释器执行 `python -m pip download --only-binary=:all: -r plugin/rag/requirements.txt -d <wheel仓库>`，将 `SCHOLAR_WHEELHOUSE` 指向该仓库。将同一依赖版本下已预热的 `model-cache` 和 `tokenizers` 复制到目标独立运行目录，再运行安装脚本。离线模式只从指定仓库安装依赖并验证本地向量缓存。插件包提供安装逻辑，wheel 仓库和向量缓存由部署方准备。

依赖使用 HKUDS 发布的 `lightrag-hku[api] 1.5.8` 和 Qdrant 发布的 `fastembed 0.9.1`。FastEmbed 准备 `BAAI/bge-small-zh-v1.5` 的 ONNX 模型和 CPU 运行时。首次下载优先使用官方 Hugging Face，失败时尝试预设镜像。进程运行时使用已缓存的模型，Embedding 不调用模型供应商接口。

原件保存在 `01_个人资料库`。引擎以只读方式提取 PDF、Word、PPT、Markdown 和 TXT。PyMuPDF 逐页提取 PDF 的文字层，RapidOCRPDF 0.4.0 识别扫描页。PNG、JPG 和 JPEG 由 RapidOCR 2.1.0 识别。ONNX Runtime 使用 CPU，中文模型随 RapidOCR wheel 安装，识图过程在本机完成。单份源文件最多 64 MB，单份 PDF 最多识别 200 页扫描页，图片或渲染页面最多 3200 万像素。图谱和向量等文件位于隐藏目录 `.lightrag_index`。启动、手动刷新和导入后执行增量扫描。

旧版 Word `.doc` 通过 OLE 签名和正文结构核验后，在隐藏索引目录生成临时 `.converted.docx` 副本供入库使用。转换优先调用本机 Microsoft Word，再尝试 WPS 或 LibreOffice。Windows 的 Python 依赖清单会安装 pywin32，转换由独立的 Python 进程完成。处理流程保留 `.doc` 原件和原文件名。

索引移出保留原件，并记录排除状态。重新导入或撤销移出时可再次建库。候选文件必须在资料库根目录内，并且是非链接的普通文件。

独立服务只绑定 127.0.0.1，由操作系统选择端口。插件用进程专用令牌请求。索引抽取通过插件连接当前模型，向模型发送提取后的文本。对话检索返回带原始文件名、原稿日期和关键词位置的原文摘录。按时间比较使用原稿标明或文件名携带的日期。
