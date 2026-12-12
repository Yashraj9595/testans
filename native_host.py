import json
import os
import re
import struct
import sys
from datetime import datetime
from urllib.parse import urlparse

if sys.platform == "win32":
    import msvcrt

    msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
    msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CAPTURES_DIR = os.path.join(BASE_DIR, "captures")
LATEST_FILE = os.path.join(BASE_DIR, "saved_html.txt")


def read_message():
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length or len(raw_length) < 4:
        return None
    message_length = struct.unpack("<I", raw_length)[0]
    raw_message = sys.stdin.buffer.read(message_length)
    if not raw_message:
        return None
    return json.loads(raw_message.decode("utf-8"))


def send_message(payload):
    encoded = json.dumps(payload).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def safe_domain(url):
    try:
        host = urlparse(url).netloc or "page"
    except Exception:
        host = "page"
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", host).strip("_") or "page"


def main():
    try:
        message = read_message()
        if not message:
            send_message({"ok": False, "error": "Empty message received."})
            return

        html = message.get("html", "")
        url = message.get("url", "")
        if not html:
            send_message({"ok": False, "error": "No HTML content provided."})
            return

        os.makedirs(CAPTURES_DIR, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"{timestamp}_{safe_domain(url)}.txt"
        filepath = os.path.join(CAPTURES_DIR, filename)

        with open(filepath, "w", encoding="utf-8") as f:
            f.write(html)

        with open(LATEST_FILE, "w", encoding="utf-8") as f:
            f.write(html)

        send_message(
            {
                "ok": True,
                "filename": filename,
                "filepath": filepath,
                "latestPath": LATEST_FILE,
            }
        )
    except Exception as exc:
        send_message({"ok": False, "error": str(exc)})


if __name__ == "__main__":
    main()
