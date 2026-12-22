# SPDX-License-Identifier: Apache-2.0
"""The connection to Markup. Plain Python, no bpy. See ../PROTOCOL.md."""

import json
import socket
import threading
from pathlib import Path

ADDRESS = Path.home() / ".markup" / "bridge.json"


class NotRunning(Exception):
    pass


class Link:
    """Sends from a thread of its own, so a slow reader never holds up the viewport."""

    def __init__(self, source, convention):
        try:
            address = json.loads(ADDRESS.read_text("utf-8"))
            self._socket = socket.create_connection(("127.0.0.1", address["port"]), timeout=3)
        except (OSError, ValueError, KeyError) as e:
            raise NotRunning("Markup isn't running. Start it, then connect.") from e
        self._socket.settimeout(None)
        self._socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self._wake = threading.Condition()
        self._queue = [{"type": "hello", "token": address["token"], "source": source, "convention": convention}]
        self._pose = None
        self._waiting = {}
        self._next = 0
        self.open = True
        self.problem = ""
        threading.Thread(target=self._send, daemon=True).start()
        threading.Thread(target=self._receive, daemon=True).start()

    def pose(self, pose):
        """Queue a camera. Only the newest one is sent."""
        with self._wake:
            self._pose = {"type": "pose", **pose}
            self._wake.notify()

    def request(self, message, done):
        """Send a message; `done(error or None)` runs on the receiving thread when it is answered."""
        with self._wake:
            self._next += 1
            self._waiting[self._next] = done
            self._queue.append({**message, "id": self._next})
            self._wake.notify()

    def close(self):
        with self._wake:
            self.open = False
            self._wake.notify()
        try:
            self._socket.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self._socket.close()

    def _send(self):
        while True:
            with self._wake:
                while self.open and not self._queue and self._pose is None:
                    self._wake.wait()
                if not self.open:
                    return
                batch, self._queue = self._queue, []
                if self._pose is not None:
                    batch.append(self._pose)
                    self._pose = None
            try:
                self._socket.sendall("".join(json.dumps(m) + "\n" for m in batch).encode())
            except OSError:
                self._lost()
                return

    def _receive(self):
        try:
            with self._socket.makefile("r", encoding="utf-8") as lines:
                for line in lines:
                    answer = json.loads(line)
                    error = None if answer.get("ok") else answer.get("error", "Unknown error")
                    done = self._waiting.pop(answer.get("id"), None)
                    if done:
                        done(error)
                    elif error:
                        self.problem = error
        except (OSError, ValueError):
            pass
        self._lost()

    def _lost(self):
        if self.open:
            self.problem = "Markup has closed."
            self.open = False
        with self._wake:
            waiting, self._waiting = self._waiting, {}
            self._wake.notify()
        for done in waiting.values():
            done("Markup closed before it finished.")
