"""Build the portable package from an audited source checkout."""

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def run(arguments, *, cwd, **options):
    return subprocess.run(arguments, cwd=cwd, check=True, **options)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Destination for the release ZIP and its checksums")
    args = parser.parse_args()
    source = Path(__file__).resolve().parent.parent
    target = args.output.resolve()
    if target == source or source in target.parents:
        raise SystemExit("Use an output directory outside the source checkout.")
    target.mkdir(parents=True, exist_ok=True)
    npm = shutil.which("npm.cmd" if sys.platform == "win32" else "npm")
    if not npm:
        raise SystemExit("npm is required to build the release.")
    plugin = source / "plugin"
    version = json.loads((plugin / "package.json").read_text(encoding="utf-8"))["version"]
    prefix = f"dsh-scholar-mode-v{version}-release"
    wrappers = (
        "install.bat", "install.sh", "uninstall.bat", "uninstall.sh", "manage.ps1", "manage.sh",
        "迁移说明.txt", "README.md", "LICENSE", "LICENSE-AGPL-3.0", "THIRD_PARTY_LICENSES.md",
    )
    produced = target / (prefix + ".zip")
    if produced.exists():
        raise SystemExit(f"Release already exists at {produced}.")

    with tempfile.TemporaryDirectory(prefix="scholar-release-", dir=target) as directory:
        temporary = Path(directory)
        check = run([npm, "pack", "./plugin", "--ignore-scripts", "--pack-destination",
                     str(temporary), "--json"], cwd=source, capture_output=True, encoding="utf-8")
        packed = json.loads(check.stdout)[0]
        archive = temporary / packed["filename"]
        with ZipFile(temporary / produced.name, "w", ZIP_DEFLATED, compresslevel=6) as bundle:
            for name in wrappers:
                bundle.write(source / name, f"{prefix}/{name}")
            bundle.write(archive, f"{prefix}/{archive.name}")
            for entry in sorted(packed["files"], key=lambda item: item["path"]):
                name = entry["path"]
                bundle.write(plugin / name, f"{prefix}/plugin/{name}")
        run([sys.executable, str(source / "tools" / "scan-release.py"), str(source),
             str(temporary / produced.name)], cwd=source)
        (temporary / produced.name).replace(produced)

    with produced.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    (target / "SHA256SUMS.txt").write_text(f"{digest}  {produced.name}\n", encoding="ascii")
    print(f"{produced.name} {digest}")


if __name__ == "__main__":
    main()
