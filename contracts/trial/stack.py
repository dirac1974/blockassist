"""Temporary: deepest stack use per function, read from the disassembly (r10 is the frame's top)."""
import re, sys
frames, name = {}, None
for line in sys.stdin:
    if m := re.match(r'[0-9a-f]+ <(.+)>:', line): name = m[1]; frames[name] = 0
    if name and (m := re.search(r'r10 - (0x[0-9a-f]+|\d+)', line)): frames[name] = max(frames[name], int(m[1], 0))
    if name and (m := re.search(r'r\d+ \+= -(0x[0-9a-f]+|\d+)', line)): frames[name] = max(frames[name], int(m[1], 0) if int(m[1], 0) <= 65536 else 0)
print('bytes of the 4096-byte frame, largest first')
for n, size in sorted(frames.items(), key=lambda f: -f[1])[:15]: print(f'{size:6} {n[:110]}')
