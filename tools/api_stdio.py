"""Direct, sequential requests over TFStudio's newline-delimited automation protocol."""

from contextlib import contextmanager
import json
from queue import Empty, Queue
import subprocess
import sys
from tempfile import TemporaryFile
from threading import Thread


class Server:
    def __init__(self, process, label, timeout):
        self.process = process
        self.label = label
        self.timeout = timeout
        self.sequence = 0
        self.hello = None
        self.responses = Queue()
        self.reader = Thread(target=self.read_stdout, daemon=True)
        self.reader.start()

    def read_stdout(self):
        try:
            for line in self.process.stdout:
                self.responses.put(line)
        finally:
            self.responses.put(None)

    def read(self, leading_blank=False):
        try:
            line = self.responses.get(timeout=self.timeout)
            # On Windows the packaged Electron application prints a line break before its hello.
            if leading_blank and line is not None and not line.strip():
                line = self.responses.get(timeout=self.timeout)
        except Empty as error:
            raise RuntimeError(f"{self.label} did not answer in {self.timeout:g}s") from error
        if line is None:
            raise RuntimeError(f"{self.label} closed stdout")
        try:
            return json.loads(line)
        except ValueError as error:
            raise RuntimeError(f"{self.label} wrote malformed JSON: {line[:160]!r}") from error

    def ask(self, name, *args, on_progress=None, **extra):
        self.sequence += 1
        request = {"id": self.sequence, "call": name, "args": args, **extra}
        self.process.stdin.write(json.dumps(request, allow_nan=False) + "\n")
        self.process.stdin.flush()
        answer = self.read()
        while on_progress is not None and answer.get("id") == self.sequence and "progress" in answer:
            on_progress(answer["progress"])
            answer = self.read()
        if answer.get("id") != self.sequence or not ("result" in answer or "error" in answer):
            raise RuntimeError(f"{self.label} returned an unexpected message for {name}: {answer!r}")
        return answer


@contextmanager
def server(command, cwd, label, timeout, **launch):
    leading_blank = launch.pop("leading_blank", False)
    with TemporaryFile() as log:
        process = subprocess.Popen(
            command, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log,
            encoding="utf-8", bufsize=1, **launch,
        )
        try:
            client = Server(process, label, timeout)
            client.hello = client.read(leading_blank)
            if (client.hello.get("hello") != "tfstudio-api" or client.hello.get("protocol") != 1
                    or "error" in client.hello):
                raise RuntimeError(f"{label} returned a failed hello: {client.hello!r}")
            yield client
        finally:
            process.stdin.close()
            try:
                status = process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                status = process.wait(timeout=5)
            client.reader.join(timeout=5)
            process.stdout.close()
            if status:
                log.seek(0)
                detail = log.read().decode("utf-8", "replace").strip()
                failed = f"{label} exited with {status}\n{detail}"
                if sys.exc_info()[0] is None:
                    raise RuntimeError(failed)
                print(failed, file=sys.stderr)
