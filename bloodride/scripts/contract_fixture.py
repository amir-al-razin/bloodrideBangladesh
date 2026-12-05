"""Creates one pending blood request through the API, so a contract check never looks at an empty list.

    python3 scripts/contract_fixture.py http://localhost:8000

A real multipart POST, exactly like the family's form, with a unique slip so the reused-image rule
does not reject it. Prints the request id, or a reason it could not.
"""
import json
import struct
import sys
import time
import urllib.request
import uuid
import zlib


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def slip() -> bytes:
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(b"\x00" + b"\xff\xff\xff" + b"\xff\xff\xff"))
        + chunk(b"IEND", b"")
    )
    return png + uuid.uuid4().bytes          # never the same slip twice


def main() -> None:
    api = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
    boundary = "----contract" + uuid.uuid4().hex
    fields = {
        "hospital_id": "1",
        "full_name": "Contract Check",
        "phone": "018" + str(int(time.time() * 1000))[-8:],
        "blood_group": "AB-",
        "bags_needed": "1",
        "urgency": "urgent",
        "needed_by": time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 6 * 3600)),
    }
    body = b""
    for key, value in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="slip"; filename="slip.png"\r\n'
             f"Content-Type: image/png\r\n\r\n").encode() + slip() + f"\r\n--{boundary}--\r\n".encode()

    request = urllib.request.Request(
        f"{api}/api/requests", data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    with urllib.request.urlopen(request, timeout=5) as answer:
        print(json.load(answer)["request_id"])


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:                  # noqa: BLE001 - the caller prints this and carries on
        print(f"could not create a fixture request: {exc}", file=sys.stderr)
        sys.exit(1)
