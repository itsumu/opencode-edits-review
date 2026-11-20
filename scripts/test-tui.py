"""Windows TUI smoke test: python test-tui.py DIRECTORY SESSION_ID (requires pywinpty).
Resume a disposable session with pending edits, wait for the actual composer slot
to render, then quit. Does not submit a prompt or invoke a model.
"""
import os
import re
import sys
import threading
from winpty import PtyProcess

exe = os.path.join(os.environ["LOCALAPPDATA"], "Programs", "ai.opencode.desktop",
                   "resources", "opencode-cli.exe")
proc = PtyProcess.spawn([exe, "--standalone", "-s", sys.argv[2]],
                        cwd=sys.argv[1], dimensions=(40, 145))
found = threading.Event()
tail = []


def read():
    try:
        while proc.isalive():
            text = proc.read()
            tail.append(text)
            if "\x1b[6n" in text:
                proc.write("\x1b[1;1R")
            visible = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", "".join(tail[-30:]))
            if "待审变更" in visible and (len(sys.argv) < 4 or sys.argv[3] in visible):
                found.set()
                break
    except EOFError:
        pass


threading.Thread(target=read, daemon=True).start()
try:
    if not found.wait(30):
        raise RuntimeError("Review bar not rendered: " + ascii("".join(tail)[-1500:]))
    print("OpenCode composer review bar: PASS")
finally:
    if proc.isalive():
        proc.terminate(force=True)
