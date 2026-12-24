"""Fails if a function of a built program keeps variables where the arguments of its calls go.

SBF passes the sixth and later arguments of a call at the very end of the caller's own 4 KB stack
frame. If the caller's variables reach that far, the call silently overwrites them; the build says
nothing. A caller only writes arguments there, so a read, or a pointer to the place, is a variable.

Usage: check-frames.py <llvm-objdump> <unstripped program.so>...
"""

import re
import subprocess
import sys

FRAME, ARGUMENTS = 4096, 64
FUNCTION = re.compile(r"^[0-9a-f]+ <(.*)>:$")
READ = re.compile(r"= \*\(u\d+ \*\)\(r10 - 0x([0-9a-f]+)\)$")
COPY = re.compile(r"(r\d) = r10$")
OFFSET = re.compile(r"(r\d) \+= -0x([0-9a-f]+)$")


def full_frames(code):
    found, function, copied, functions = {}, "", None, 0
    for line in code.splitlines():
        if start := FUNCTION.match(line):
            # Labels inside a function look the same.
            if not start[1].startswith("LBB"):
                function, functions = start[1], functions + 1
            continue
        read, offset, copy = READ.search(line), OFFSET.search(line), COPY.search(line)
        place = int(read[1], 16) if read else int(offset[2], 16) if offset and offset[1] == copied else 0
        copied = copy[1] if copy else None
        if place > FRAME - ARGUMENTS:
            found[function] = max(place, found.get(function, 0))
    # A program without symbols would pass unseen.
    if functions < 100:
        sys.exit(f"only {functions} functions found; is the program stripped?")
    return found


def main():
    objdump, *programs = sys.argv[1:]
    failed = not programs
    for program in programs:
        command = [objdump, "-d", "-C", "--no-show-raw-insn", program]
        code = subprocess.run(command, check=True, capture_output=True, text=True).stdout
        for function, place in full_frames(code).items():
            print(f"::error::{program}: {function} keeps variables {place} bytes deep in a {FRAME}-byte frame; split it")
            failed = True
    if failed:
        sys.exit(1)
    print(f"{len(programs)} programs: no function keeps variables where the arguments of its calls go")


if __name__ == "__main__":
    main()
