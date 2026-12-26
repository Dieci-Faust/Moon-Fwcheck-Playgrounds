"""Deterministic, synthetic P8 capture fixtures. No sockets or host interfaces."""

from ipaddress import ip_address
from struct import iter_unpack, pack


def query(src, dst, proto, port):
    return dict(src=src, dst=dst, proto=proto, sport=42000, dport=port)


FOUR = [query("203.0.113.9", "198.51.100.20", "tcp", port) for port in (6379, 443, 22)]
FOUR.append(query("192.0.2.10", "198.51.100.20", "tcp", 22))
DNS6 = query("2001:db8::1", "2001:db8::2", "udp", 53)
DEMO = FOUR[:1] + [DNS6] + FOUR[1:] + FOUR * 15 + [FOUR[-1]]


def checksum(data):
    """Internet checksum over big-endian words, padding odd lengths only for the sum."""
    total = sum(word for (word,) in iter_unpack("!H", data + bytes(len(data) % 2)))
    while total >> 16:
        total = (total & 0xffff) + (total >> 16)
    return total ^ 0xffff


def frame(item, *, ethernet=True, payload=b""):
    src, dst = (ip_address(item[key]) for key in ("src", "dst"))
    addresses = src.packed + dst.packed
    ports = pack("!HH", item["sport"], item["dport"])
    if item["proto"] == "tcp":
        proto, offset = 6, 16
        header = ports + pack("!IIHHHH", 0, 0, 0x5002, 4096, 0, 0)
    else:
        proto, offset = 17, 6
        header = ports + pack("!HH", 8 + len(payload), 0)
    size = len(header) + len(payload)
    if src.version == 4:
        kind = 0x0800
        prefix = pack("!BBHHHBB", 0x45, 0, 20 + size, 0, 0, 64, proto)
        ip = prefix + pack("!H", checksum(prefix + b"\0\0" + addresses)) + addresses
        pseudo = addresses + pack("!BBH", 0, proto, size)
    else:
        kind = 0x86dd
        ip = pack("!IHBB", 6 << 28, size, proto, 64) + addresses
        pseudo = addresses + pack("!I3xB", size, proto)
    value = checksum(pseudo + header + payload)
    if proto == 17 and value == 0:
        value = 0xffff
    packet = ip + header[:offset] + pack("!H", value) + header[offset + 2:] + payload
    if not ethernet:
        return packet
    macs = bytes.fromhex("020000000002 020000000001")
    return (macs + pack("!H", kind) + packet).ljust(60, b"\0")


def block(kind, body):
    size = 12 + len(body)
    return pack("<II", kind, size) + body + pack("<I", size)


def capture(frames, *, pcapng=True, ethernet=True):
    """Timestamps descend so a time sort would change physical packet order."""
    link = 1 if ethernet else 101
    if pcapng:
        chunks = [block(0x0a0d0d0a, pack("<IHHq", 0x1a2b3c4d, 1, 0, -1)),
                  block(1, pack("<HHI", link, 0, 65535))]
    else:
        chunks = [pack(">IHHIIII", 0xa1b2c3d4, 2, 4, 0, 0, 65535, link)]
    for index, data in enumerate(frames):
        size = len(data)
        seconds = len(frames) - index
        if pcapng:
            epb = pack("<IIIII", 0, 0, seconds * 1_000_000, size, size)
            chunks.append(block(6, epb + data + bytes(-size % 4)))
        else:
            chunks.append(pack(">IIII", seconds, 0, size, size) + data)
    return b"".join(chunks)


def demo_capture():
    """66 Ethernet II packets in one little-endian PCAPNG section."""
    return capture([frame(item) for item in DEMO])
