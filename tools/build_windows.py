#!/usr/bin/env python3
"""Build the portable Windows version: the committed app plus a private copy of Python.

Usage: python tools/build_windows.py [--out dist] [--python-package python.nupkg]
Works on any system with git and Python 3.8+. The same commit gives the same zip, byte for byte: files come from the
commit (not the working folder), the order, dates and attributes are fixed, and nothing is compressed.
The Python package comes from nuget.org (published there by the Python project) and must have the SHA-256 below.
"""
import argparse
import hashlib
import io
import json
import re
import subprocess
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYTHON = "3.13.17"
SHA256 = "dce409744b088f94c6e37ba41f8100c384c27e029e843237364c602d30d475e5"
URL = f"https://api.nuget.org/v3-flatcontainer/python/{PYTHON}/python.{PYTHON}.nupkg"
# The launcher needs a small part of Python. Encryption, databases and package tools are left out.
TOP = {"python.exe", "python3.dll", "python313.dll", "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE.txt"}
DLLS = {"_socket.pyd", "select.pyd", "_overlapped.pyd", "_asyncio.pyd", "unicodedata.pyd", "_ctypes.pyd", "libffi-8.dll"}
NOT_LIB = {"site-packages", "ensurepip", "venv", "idlelib", "tkinter", "turtledemo", "test", "unittest", "pydoc_data",
           "lib2to3", "sqlite3", "dbm", "curses", "__pycache__", "_pyrepl"}
NOT_APP = re.compile(r"app/(tests|e2e)/")


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), "-c", "core.autocrlf=false", *args], check=True, stdout=subprocess.PIPE).stdout


def runtime(package):
    data = Path(package).read_bytes() if package else urllib.request.urlopen(URL, timeout=120).read()
    got = hashlib.sha256(data).hexdigest()
    if got != SHA256:
        sys.exit(f"The Python package has SHA-256 {got}, expected {SHA256}. Nothing was built.")
    files = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            part = name.split("/")
            if part[0] != "tools" or name.endswith("/"):
                continue
            keep = (len(part) == 2 and part[1] in TOP) or (part[1] == "DLLs" and part[-1] in DLLS) or \
                   (part[1] == "Lib" and part[2] not in NOT_LIB and "__pycache__" not in part)
            if keep:
                files["runtime/" + "/".join(part[1:])] = z.read(name)
    missing = [n for n in TOP if f"runtime/{n}" not in files] + [n for n in ("_socket.pyd", "select.pyd") if f"runtime/DLLs/{n}" not in files]
    if missing:
        sys.exit(f"The Python package lacks {', '.join(missing)}.")
    # fixed module paths: another Python on the computer and PYTHON* variables have no influence
    files["runtime/python313._pth"] = b"Lib\r\nDLLs\r\n"
    return files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="dist")
    ap.add_argument("--python-package", help="a downloaded python.nupkg, for building without internet")
    args = ap.parse_args()
    commit = git("rev-parse", "HEAD").decode().strip()
    if git("status", "--porcelain", "--untracked-files=no").strip():
        print("Note: uncommitted changes are not in the build.")
    files = {}
    with tarfile.open(fileobj=io.BytesIO(git("archive", "--format=tar", "HEAD", "app", "run.py", "library.lock.json", "tools/windows"))) as t:
        for m in t.getmembers():
            if m.isfile() and not NOT_APP.match(m.name):
                files[re.sub(r"^tools/windows/", "", m.name)] = t.extractfile(m).read()
    version = re.search(r"APP_VERSION = '([^']+)'", files["app/src/version.mjs"].decode()).group(1)
    text = files["README.txt"].decode().replace("@VERSION@", version).replace("@PYTHON@", PYTHON)
    files["README.txt"] = text.replace("\r\n", "\n").replace("\n", "\r\n").encode()
    files.update(runtime(args.python_package))
    files["BUILD.json"] = (json.dumps({
        "name": "KPA Electrochemistry", "version": version, "status": "release; not yet compared with known results of real measurements",
        "commit": commit, "python": {"version": PYTHON, "source": URL, "sha256": SHA256},
        "files": {n: hashlib.sha256(files[n]).hexdigest() for n in sorted(files)}}, indent=1) + "\n").encode()
    top = f"KPA-Electrochemistry-{version}-windows-x64"
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{top}.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        for n in sorted(files):
            info = zipfile.ZipInfo(f"{top}/{n}", (1980, 1, 1, 0, 0, 0))
            info.create_system, info.external_attr = 0, 0
            z.writestr(info, files[n])
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    (out / f"{top}.zip.sha256").write_bytes(f"{digest}  {path.name}\n".encode())
    print(f"{path}\n{len(files)} files, {path.stat().st_size / 1e6:.1f} MB, commit {commit}\nSHA-256 {digest}")


if __name__ == "__main__":
    main()
