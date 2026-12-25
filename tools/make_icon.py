"""Buat ikon aplikasi (PNG + ICO) tanpa dependensi eksternal."""
import struct, zlib, os

S = 512
def pixel(x, y):
    # latar gradasi teal gelap
    t = y / S
    r, g, b = int(10 + 6*t), int(90 - 30*t), int(110 - 20*t)
    # huruf A putih: dua kaki miring + palang tengah
    cx = S // 2
    top, bot = 110, 402
    if top <= y <= bot:
        half = 26 + (y - top) * 118 // (bot - top)   # lebar bukaan membesar ke bawah
        leg = 52
        if abs(abs(x - cx) - half) <= leg // 2:
            return (245, 248, 250)
        if 268 <= y <= 312 and abs(x - cx) <= half:
            return (245, 248, 250)
    return (r, g, b)

raw = bytearray()
for y in range(S):
    raw.append(0)
    for x in range(S):
        raw += bytes(pixel(x, y))

def chunk(tag, data):
    c = struct.pack(">I", len(data)) + tag + data
    return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", S, S, 8, 2, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
       + chunk(b"IEND", b""))

out = os.path.join(os.path.dirname(__file__), "..", "src-tauri", "icons")
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, "icon.png"), "wb") as f:
    f.write(png)
# ICO dengan PNG tertanam (didukung Windows Vista ke atas)
ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 22) + png
with open(os.path.join(out, "icon.ico"), "wb") as f:
    f.write(ico)
print("ikon dibuat:", len(png), "byte PNG")
