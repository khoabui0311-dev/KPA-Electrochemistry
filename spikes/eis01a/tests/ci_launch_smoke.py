"""Qualification harness only: start the unchanged app process on native runner.
On Windows exercise launch.cmd as shipped; this verifies loopback serving, not
that an interactive desktop/default-browser window appears. No installed app.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import queue
import re
import signal
import subprocess
import sys
import threading
import time
from urllib.request import build_opener, ProxyHandler
from urllib.error import URLError

APP = Path(__file__).resolve().parents[1]
URL = re.compile(r'^EIS Studio architecture spike: (http://127\.0\.0\.1:(\d+)/)$')
PIN = 'a0d27bffe36c4b853546aac18fbbf908e16d0c98'


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def read_json(opener, base, suffix, timeout=1.5):
    with opener.open(base + suffix, timeout=timeout) as response:
        require(response.status == 200, f'{suffix}: HTTP {response.status}')
        return json.load(response)


def stop(process):
    if os.name == 'nt':
        # Terminate only the owned launcher tree on the disposable CI runner.
        if process.poll() is None:
            subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'],
                           check=True, timeout=15, capture_output=True, text=True)
        process.wait(timeout=10)
    else:
        if process.poll() is None:
            process.send_signal(signal.SIGINT)
        try:
            require(process.wait(timeout=10) == 0, 'CLI did not exit cleanly')
        finally:
            if process.poll() is None:
                process.kill(); process.wait(timeout=10)


def smoke():
    require(sys.version_info[:2] == (3,12), 'Run with Python 3.12')
    if os.name == 'nt':
        # This is the same interpreter selector that the frozen launch.cmd uses.
        subprocess.run(['py','-3.12','-c','import sys; assert sys.version_info[:2] == (3,12); print(sys.version)'], check=True, timeout=20)
        command = ['cmd.exe','/d','/c','launch.cmd']
        flags = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        command = [sys.executable,'server.py','--no-open','--port','0']
        flags = 0
    print('Launch command:', command, flush=True)
    process = subprocess.Popen(command, cwd=APP, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True, bufsize=1,
                               creationflags=flags)
    output = queue.Queue()
    def pump():
        try:
            for line in process.stdout:
                line=line.rstrip('\r\n');print('APP:',line,flush=True);output.put(line)
        finally:
            output.put(None)
    thread=threading.Thread(target=pump,daemon=True);thread.start()
    opener=build_opener(ProxyHandler({}))  # Exact local origin; do not send mock requests through proxies.
    base=None
    try:
        deadline=time.monotonic()+35
        while time.monotonic()<deadline:
            try: line=output.get(timeout=max(0.1,deadline-time.monotonic()))
            except queue.Empty: break
            if line is None: break
            match=URL.fullmatch(line)
            if match:
                base=match.group(1); require(0<int(match.group(2))<65536,'Invalid port');break
        require(base is not None, f'No loopback startup URL; return code {process.poll()}')
        deadline=time.monotonic()+30
        while True:
            try:
                health=read_json(opener,base,'api/health');break
            except (URLError,TimeoutError,ConnectionError):
                require(process.poll() is None and time.monotonic()<deadline,'Loopback health failed')
                time.sleep(.25)
        require(health=={'status':'ok','mode':'synthetic-spike'},'Wrong health response')
        fixture=read_json(opener,base,'api/mock-workbook')
        require(fixture['fixture_blob']==PIN,'Fixture identity mismatch')
        require(fixture['source']=='synthetic-only','Wrong source mode')
        require([(x['id'],len(x['rows'])) for x in fixture['datasets']]==[('F05',9),('F01',4)],'Wrong fixture IDs/row counts')
        require([x['f_Hz'] for x in fixture['datasets'][1]['rows']]==[100,1,10,10],'Repeated-frequency acquisition order changed')
        print('Native launch, HTTP health, pinned fixture and duplicate order passed',flush=True)
    finally:
        stop(process);thread.join(timeout=3)
    if base:
        try:
            with opener.open(base+'api/health',timeout=1.5):
                raise AssertionError('Owned server still listening after process cleanup')
        except (URLError,TimeoutError,ConnectionError):
            print('Owned local process stopped',flush=True)


if __name__=='__main__': smoke()
