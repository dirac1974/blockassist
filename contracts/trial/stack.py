"""Temporary: stack use per function, from the disassembly. r10 is the top of a 4096-byte frame.
Arguments after the fifth are passed at the very bottom of the frame, so locals must stay above them."""
import re, sys
frames, name = {}, None
for line in sys.stdin:
    if m := re.match(r'[0-9a-f]+ <(.+)>:', line):
        if not m[1].startswith('LBB'): name = m[1]; frames[name] = set()
    if not name: continue
    for m in re.finditer(r'r10 - (0x[0-9a-f]+|\d+)', line): frames[name].add(int(m[1], 0))
    if m := re.search(r'r\d+ \+= -(0x[0-9a-f]+|\d+)', line):
        if int(m[1], 0) < 4096: frames[name].add(int(m[1], 0))
rows = [(max([o for o in f if o < 3800] or [0]), sum(o >= 3800 for o in f), n) for n, f in frames.items()]
print('locals, argument slots, function (4096 bytes to a frame)')
for size, slots, n in sorted(rows, reverse=True)[:14]: print(f'{size:6} {slots:3} {n[:100]}')
