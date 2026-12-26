import struct
import zlib

import qrcode


def _chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def render_qr_png(payload: str, box_size: int = 8, border: int = 4) -> bytes:
    if (
        not isinstance(payload, str)
        or not payload.strip()
        or type(box_size) is not int
        or box_size < 1
        or type(border) is not int
        or border < 0
    ):
        raise ValueError("无效二维码内容或尺寸")
    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=box_size, border=border
    )
    qr.add_data(payload)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    size = len(matrix) * box_size
    header = struct.pack(">IIBBBBB", size, size, 8, 0, 0, 0, 0)
    rows = bytearray()
    for row in matrix:
        pixels = b"".join((b"\x00" if dark else b"\xff") * box_size for dark in row)
        rows.extend((b"\x00" + pixels) * box_size)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", zlib.compress(rows))
        + _chunk(b"IEND", b"")
    )
