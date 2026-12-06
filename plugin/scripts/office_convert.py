"""Convert a private Office copy with installed desktop tools, without a shell."""

from contextlib import suppress
from pathlib import Path
import os
import shutil
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

from canvas_ooxml import CanvasError
from scholar_io import claim, directory, reparse


OLE_SIGNATURE = bytes.fromhex("D0CF11E0A1B11AE1")
MAX_FILE_BYTES = 64 * 1024 * 1024
COM_LIMIT = 65
BUSY = 2
FAILED = 3


def document_stat(path):
    entry = path.lstat()
    if not stat.S_ISREG(entry.st_mode) or reparse(entry) or not 0 < entry.st_size <= MAX_FILE_BYTES:
        raise CanvasError("请使用完整的本地文档，大小须在 64 MB 以内。", "invalid_office_file")
    return entry.st_size, entry.st_mtime_ns, entry.st_ino


def check_legacy_doc(path):
    import olefile

    with path.open("rb") as stream:
        if stream.read(8) != OLE_SIGNATURE:
            raise CanvasError("这个文件不是 Word 97–2003 文档。请核对原件或另存为 DOCX。", "invalid_legacy_word")
    try:
        with olefile.OleFileIO(path) as document:
            if not document.exists("WordDocument") or not (document.exists("0Table") or document.exists("1Table")):
                raise CanvasError("这个旧文件没有可读取的 Word 正文。请用 Office 另存为 DOCX。", "invalid_legacy_word")
            header = document.openstream("WordDocument").read(12)
            if len(header) < 12 or header[:2] != b"\xec\xa5":
                raise CanvasError("这个旧 Word 文件的正文结构不完整。", "invalid_legacy_word")
            if int.from_bytes(header[10:12], "little") & 0x0100:
                raise CanvasError("旧 Word 有密码保护，请先另存无密码的副本。", "encrypted")
    except OSError as error:
        raise CanvasError("旧 Word 文件结构损坏，请用本地 Office 打开并另存为 DOCX。", "invalid_legacy_word") from error


def convert_office(source, output, action):
    source_extension = source.suffix.lower()
    if action == "convert" and source_extension == ".doc":
        extension = ".docx"
    elif action == "export-pdf" and source_extension in {".docx", ".pptx"}:
        extension = ".pdf"
    else:
        raise CanvasError("当前格式不支持此本地转换。", "invalid_office_file")
    if not output.is_absolute() or output.suffix.lower() != extension or os.path.lexists(output):
        raise CanvasError("不能覆盖原件或已有版本。", "invalid_output")
    directory(source.parent)
    target = directory(output.parent)
    original = document_stat(source)
    with TemporaryDirectory(prefix=".scholar-office-", dir=target) as temp:
        private = Path(temp)
        staging = private / ("source" + source_extension)
        shutil.copyfile(source, staging)
        if document_stat(source) != original:
            raise CanvasError("文档在转换期间更新了，请刷新后重试。", "stale_selection")
        if action == "convert":
            check_legacy_doc(staging)
        word = source_extension in {".doc", ".docx"}
        converted = private / ("working" + extension)
        busy = False
        names = (("Word.Application", "WINWORD.EXE", "Microsoft Word"), ("KWPS.Application", "WPS.EXE", "WPS 文字")) if word else (
            ("PowerPoint.Application", "POWERPNT.EXE", "Microsoft PowerPoint"), ("KWPP.Application", "WPP.EXE", "WPS 演示"))
        office_available = False
        for program, image, label in names:
            if not registered(program):
                continue
            office_available = True
            status = run_com(program, image, staging, converted, action)
            if status == 0 and usable_file(converted, extension):
                claim(converted, output)
                return {"engine": label}
            busy |= status == BUSY
            converted.unlink(missing_ok=True)
        libreoffice = libreoffice_binary()
        if libreoffice:
            if run_libreoffice(libreoffice, staging, converted, private, extension) and usable_file(converted, extension):
                claim(converted, output)
                return {"engine": "LibreOffice"}
        if busy:
            raise CanvasError("本地 Office 正在使用，请保存工作并关闭对应的 Office 窗口后重试。", "office_busy")
        if office_available or libreoffice:
            raise CanvasError("本地 Office 没有完成转换。请确认该文件能在 Office 中打开后重试。", "office_failed")
        if action == "convert":
            raise CanvasError("这是一份旧版 Word 文档。请安装 Microsoft Word、WPS 文字或 LibreOffice，或将原件另存为 DOCX 后再打开。",
                              "office_unavailable")
        raise CanvasError("导出 PDF 需要本地 Office。请安装 Microsoft Office、WPS 或 LibreOffice 后重试。", "office_unavailable")


def usable_file(path, extension):
    try:
        document_stat(path)
        if extension == ".pdf":
            with path.open("rb") as stream:
                return stream.read(5) == b"%PDF-"
        with ZipFile(path) as package:
            return "word/document.xml" in package.namelist() and "[Content_Types].xml" in package.namelist()
    except (BadZipFile, CanvasError, OSError):
        return False


def registered(program):
    if os.name != "nt":
        return False
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, program + "\\CLSID"):
            return True
    except OSError:
        return False


def private_environment():
    return {key: value for key, value in os.environ.items()
            if not any(part in key.upper() for part in ("KEY", "TOKEN", "PASSWORD", "CREDENTIAL"))}


def com_environment():
    env = private_environment()
    # Office COM starts under the installed Windows account. Restore only its
    # profile hints in this helper process. DeepSeek and working paths stay isolated.
    try:
        import pywintypes
        import win32api
        import win32con
        import win32profile
        import win32security
    except ImportError:
        return env
    with suppress(OSError, pywintypes.error):
        token = win32security.OpenProcessToken(win32api.GetCurrentProcess(), win32con.TOKEN_QUERY | win32con.TOKEN_DUPLICATE)
        try:
            installed = win32profile.CreateEnvironmentBlock(token, False)
            for name in ("USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH"):
                if installed.get(name):
                    env[name] = installed[name]
        finally:
            token.Close()
    return env


def run_com(program, image, source, output, action):
    try:
        from importlib.util import find_spec

        if find_spec("win32com") is None:
            return FAILED
        result = subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), "--com",
                                 program, image, str(source), str(output), action],
                                env=com_environment(), cwd=source.parent, timeout=COM_LIMIT + 18,
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
        if result.returncode == FAILED and result.stderr:
            sys.stderr.buffer.write(result.stderr[-1500:])
        return result.returncode
    except (OSError, subprocess.TimeoutExpired):
        return FAILED


def office_processes(image):
    import ctypes
    from ctypes import wintypes

    import pywintypes
    import win32api
    import win32process

    query = ctypes.WinDLL("kernel32", use_last_error=True).QueryFullProcessImageNameW
    query.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    query.restype = wintypes.BOOL
    for pid in win32process.EnumProcesses():
        with suppress(OSError, pywintypes.error):
            handle = win32api.OpenProcess(0x1000, False, pid)
            try:
                name = ctypes.create_unicode_buffer(32768)
                length = wintypes.DWORD(len(name))
                if query(int(handle), 0, name, ctypes.byref(length)) and Path(name.value).name.casefold() == image.casefold():
                    yield pid
            finally:
                handle.Close()


def run_com_worker(program, image, source, output, action):
    import pythoncom
    import pywintypes
    import win32api
    import win32event
    from win32com.client import DispatchEx

    mutex = win32event.CreateMutex(None, False, "Local\\ScholarCanvasOffice-" + image)
    acquired = win32event.WaitForSingleObject(mutex, 16_000) in {0, 128}
    if not acquired:
        mutex.Close()
        return BUSY
    app = document = documents = None
    original_values = {}
    owned = False
    process_ids = []
    word = source.suffix in {".doc", ".docx"}
    pythoncom.CoInitialize()
    try:
        existing = set(office_processes(image))
        # Word supports multiple independent automation processes. PowerPoint
        # and WPS may reuse the user's running instance and are left alone.
        if existing and program != "Word.Application":
            return BUSY
        app = DispatchEx(program)
        documents = app.Documents if word else app.Presentations
        spawned = set(office_processes(image)) - existing
        if documents.Count or (existing and not spawned):
            return BUSY
        owned = True
        process_ids = spawned
        for key, value in (("AutomationSecurity", 3), ("DisplayAlerts", 0 if word else 1)):
            original_values[key] = getattr(app, key)
            setattr(app, key, value)
        if word:
            app.Visible = False
            document = documents.Open(str(source), False, True, False, "", "", False, "", "", Visible=False)
            if action == "convert":
                save = getattr(document, "SaveAs2", None) or document.SaveAs
                save(str(output), 16, AddToRecentFiles=False)
            else:
                document.Repaginate()
                document.ExportAsFixedFormat(str(output), 17)
        else:
            document = documents.Open(str(source), -1, 0, 0)
            document.SaveCopyAs(str(output), 32, 0)
        return 0
    except Exception as error:
        print(type(error).__name__, str(error)[:1000], file=sys.stderr)
        return FAILED
    finally:
        if document is not None:
            with suppress(Exception):
                document.Close(0) if word else document.Close()
        if app is not None and owned:
            for key, value in original_values.items():
                with suppress(Exception):
                    setattr(app, key, value)
            with suppress(Exception):
                if documents.Count == 0:
                    app.Quit(0) if word else app.Quit()
        document = documents = app = None
        pythoncom.CoUninitialize()
        for pid in process_ids:
            with suppress(OSError, pywintypes.error):
                handle = win32api.OpenProcess(0x100000, False, pid)
                try:
                    win32event.WaitForSingleObject(handle, 4000)
                finally:
                    handle.Close()
        win32event.ReleaseMutex(mutex)
        mutex.Close()


def libreoffice_binary():
    if command := shutil.which("soffice") or shutil.which("libreoffice"):
        return command
    names = []
    if os.name == "nt":
        for root in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")):
            if root:
                names.append(Path(root) / "LibreOffice" / "program" / "soffice.exe")
    elif sys.platform == "darwin":
        names.append(Path("/Applications/LibreOffice.app/Contents/MacOS/soffice"))
    return next((str(path) for path in names if path.is_file()), None)


def run_libreoffice(command, source, output, private, extension):
    generated = private / source.with_suffix(extension).name
    try:
        result = subprocess.run([command, "-env:UserInstallation=" + (private / "profile").as_uri(),
                                 "--headless", "--convert-to", extension[1:], "--outdir", str(private), str(source)],
                                cwd=private, env=private_environment(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                timeout=COM_LIMIT, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        if result.returncode == 0 and generated.is_file():
            generated.rename(output)
            return True
    except (OSError, subprocess.TimeoutExpired):
        pass
    return False


if __name__ == "__main__" and len(sys.argv) == 7 and sys.argv[1] == "--com":
    sys.exit(run_com_worker(sys.argv[2], sys.argv[3], Path(sys.argv[4]), Path(sys.argv[5]), sys.argv[6]))
