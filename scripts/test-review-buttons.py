"""Windows ConPTY mouse-routing regression. Usage: python test-review-buttons.py
TEST_WORKSPACE TEST_SESSION_ID. Requires pywinpty and pyte. No real editor writes.
"""
import http.server
import json
import os
from pathlib import Path
import queue
import sys
import tempfile
import threading
from urllib.parse import urlsplit, parse_qs

import pyte
from winpty import PtyProcess


def main(directory, sid):
    directory = str(Path(directory).resolve())
    actions = queue.Queue()

    class Receiver(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            actions.put(parse_qs(urlsplit(self.path).query)['action'][0])
            self.send_response(202)
            self.end_headers()

        def log_message(self, *args):
            pass

    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Receiver) as httpd, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        env = {**os.environ, 'EDITS_REVIEW_HOME': tmp, 'EDITS_REVIEW_LANG': 'zh-CN'}
        registry = Path(tmp, 'editor-windows')
        registry.mkdir()
        (registry / 'test.json').write_text(json.dumps(dict(port=httpd.server_port, pid=os.getpid(),
            token='test', folders=[directory], time=1)), encoding='utf8')
        fixtures = [
            (dict(path='added.txt', base=None, tip='b', plus=1, minus=0), '4cc991'),
            (dict(path='modified.txt', base='a', tip='b', plus=1, minus=1), 'e6bd6c'),
            (dict(path='deleted.txt', base='a', tip=None, plus=0, minus=1), 'ec7c84'),
        ]
        Path(tmp, sid+'.json').write_text(json.dumps(dict(version=1, sid=sid, root=directory, active=[],
            warnings=[], files=[f for f, _ in fixtures])), encoding='utf8')
        exe = Path(env['LOCALAPPDATA'], 'Programs/ai.opencode.desktop/resources/opencode-cli.exe')
        proc = PtyProcess.spawn([str(exe), '--standalone', '-s', sid], cwd=directory, env=env, dimensions=(40, 145))
        screen = pyte.Screen(145, 40)
        stream = pyte.Stream(screen)
        ready = threading.Event()
        positions = {}
        frames = threading.Condition()
        underlined = set()

        def read():
            try:
                while proc.isalive():
                    text = proc.read()
                    if '\x1b[6n' in text:
                        proc.write('\x1b[1;1R')
                    stream.feed(text)
                    active = set()
                    for y, line in enumerate(screen.display):
                        for f, _ in fixtures:
                            name = f['path']
                            if name in line:
                                cells = screen.buffer[y]
                                start = ''.join(cells[x].data or ' ' for x in range(screen.columns)).index(name)
                                positions[name] = (start+1, y+1)
                                if all(cells[x].underscore for x in range(start, start+len(name))):
                                    active.add(name)
                        for label in ('全部保留', '全部拒绝'):
                            if label not in line:
                                continue
                            cells = screen.buffer[y]
                            for col in range(screen.columns-1):
                                if ''.join(cells[x].data for x in range(col, min(col+8, screen.columns))).startswith(label):
                                    positions[label] = (col+4, y+1)
                                    if cells[col].underscore:
                                        active.add(label)
                                    break
                    with frames:
                        underlined.clear()
                        underlined.update(active)
                        frames.notify_all()
                    if len(positions) == 2 + len(fixtures):
                        ready.set()
            except (EOFError, OSError):
                pass

        threading.Thread(target=read, daemon=True).start()
        try:
            assert ready.wait(25), 'No buttons on screen'
            for f, expected in fixtures:
                name = f['path']
                y = next(i for i, row in enumerate(screen.display) if name in row)
                cells = screen.buffer[y]
                line = ''.join(cells[x].data or ' ' for x in range(screen.columns))
                def check_color(text, color):
                    start = line.index(text)
                    actual = {cells[x].fg for x in range(start, start + len(text))}
                    assert actual == {color}, (name, text, actual, color)
                check_color(name, expected)
                for count, sign, color in [(f['plus'], '+', '4cc991'), (f['minus'], '−', 'ec7c84')]:
                    if count:
                        check_color(sign + str(count), color)
                    else:
                        assert sign not in line
                print(f'{name}: filename #{expected}, counts correct')
            x, y = positions['全部拒绝']
            kx, ky = positions['全部保留']
            for mx, my, expected in [(x, y, {'全部拒绝'}), (kx, ky, {'全部保留'}),
                                     *((*positions[f['path']], {f['path']}) for f, _ in fixtures), (1, y, set())]:
                proc.write(f'\x1b[<35;{mx};{my}M')
                with frames:
                    assert frames.wait_for(lambda: underlined == expected, timeout=5), (expected, underlined)
            print('Hover: reject -> keep -> added -> modified -> deleted -> outside')
            dx, dy = positions['deleted.txt']
            proc.write(f'\x1b[<0;{dx};{dy}M\x1b[<0;{dx};{dy}m')
            assert actions.get(timeout=10) == 'open'
            proc.write(f'\x1b[<2;{x};{y}M\x1b[<2;{x};{y}m')
            proc.write(f'\x1b[<0;{x};{y}M\x1b[<32;{kx};{ky}M\x1b[<0;{kx};{ky}m')
            try:
                unexpected = actions.get(timeout=1)
            except queue.Empty:
                pass
            else:
                raise AssertionError(f'right-click or drag unexpectedly dispatched {unexpected}')
            for label, expected in [('全部保留', 'keep'), ('全部拒绝', 'reject')]:
                x, y = positions[label]
                proc.write(f'\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m')
                actual = actions.get(timeout=10)
                print(f'button {expected}, terminal cell {x},{y} -> {actual}')
                assert actual == expected
        finally:
            proc.terminate(force=True)
            httpd.shutdown()


if __name__ == '__main__':
    main(*sys.argv[1:])
