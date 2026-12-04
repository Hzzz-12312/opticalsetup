# SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Local workbench with native file dialogs and session-scoped file handles."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1:5183"
PREFIX = "/desktop-files/"
# A dialog nobody answers must not pin a worker thread for ever.
DIALOG_TIMEOUT_S = 300
handles = {}
handles_lock = threading.Lock()
# One file dialog at a time, and never while holding handles_lock: a dialog is
# a UI wait, and a lock held across it would make every later file request wait
# behind a window the visitor may never have seen. That is what used to freeze
# Open and Save until the launcher was restarted.
dialog_lock = threading.Lock()


class DialogBusy(Exception):
    """A dialog is already open; answer at once instead of queueing."""


def choose(action):
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    options = dict(parent=root, filetypes=[("OpticalSetup JSON", "*.json")])
    try:
        if action == "open":
            return filedialog.askopenfilename(**options)
        return filedialog.asksaveasfilename(initialfile="optical-setup.json",
                                            defaultextension=".json", **options)
    finally:
        root.destroy()


def native_path(action):
    # Each dialog owns its GUI thread. Transfer Unicode paths as UTF-8.
    try:
        raw = subprocess.check_output(
            [sys.executable, __file__, "--dialog", action], timeout=DIALOG_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise ValueError("文件窗口长时间没有操作，已自动关闭") from None
    return raw.decode("utf-8")


def choose_path(action):
    if not dialog_lock.acquire(blocking=False):
        raise DialogBusy()
    try:
        return native_path(action)
    finally:
        dialog_lock.release()


def write_atomic(path, scene):
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            tmp = Path(f.name)
            f.write(scene.encode("utf-8"))
        os.replace(tmp, path)
        tmp = None
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)


def operate(action, data):
    if action == "open":
        selected = choose_path("open")
        if not selected:
            return {"cancelled": True}
        path = Path(selected)
        if path.suffix.lower() != ".json":
            raise ValueError("请选择 JSON 文件")
        scene = path.read_text(encoding="utf-8-sig")
        token = secrets.token_urlsafe(32)
        with handles_lock:
            handles[token] = path
        return {"token": token, "name": path.name, "scene": scene}
    if action != "save":
        raise ValueError("未知文件操作")
    scene = data["scene"]
    if not isinstance(json.loads(scene).get("elements"), list):
        raise ValueError("无效的光路文件")
    token = data.get("token")
    if token:
        with handles_lock:
            path = handles.get(token)
        if path is None:
            raise ValueError("文件连接已失效，请重新打开原文件")
    else:
        selected = choose_path("save")
        if not selected:
            return {"cancelled": True}
        path = Path(selected)
        if path.suffix.lower() != ".json":
            raise ValueError("请选择 JSON 文件")
        token = secrets.token_urlsafe(32)
    write_atomic(path, scene)
    with handles_lock:
        handles[token] = path
    return {"token": token, "name": path.name}


class Handler(SimpleHTTPRequestHandler):
    def reply(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == PREFIX + "ready":
            # `dialogOpen` lets the page tell a dialog that is still waiting
            # from a launcher that needs restarting.
            self.reply({"desktopFiles": 1, "dialogOpen": dialog_lock.locked()})
        else:
            super().do_GET()

    def do_POST(self):
        if (self.headers.get("Host") != HOST or self.headers.get("Origin") != "http://" + HOST
                or self.headers.get("Content-Type") != "application/json"
                or self.path not in (PREFIX + "open", PREFIX + "save")):
            self.send_error(403)
            return
        try:
            length = int(self.headers["Content-Length"])
            if length < 0 or length > 64 * 1024 * 1024:
                raise ValueError("文件大小超过限制")
            data = json.loads(self.rfile.read(length))
            result = operate(self.path[len(PREFIX):], data)
        except DialogBusy:
            self.reply({"error": "另一个文件窗口已打开，请先完成或关闭它"}, 409)
        except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError) as err:
            self.reply({"error": str(err)}, 400)
        else:
            self.reply(result)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--dialog"]:
        sys.stdout.buffer.write(choose(sys.argv[2]).encode("utf-8"))
    else:
        os.chdir(ROOT)
        server = ThreadingHTTPServer(("127.0.0.1", 5183), Handler)
        server.daemon_threads = True
        if "--no-open" not in sys.argv:
            threading.Timer(0.3, webbrowser.open, args=["http://" + HOST + "/sketch/?desktop=1"]).start()
        server.serve_forever()
