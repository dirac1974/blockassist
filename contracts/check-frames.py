"""Fails if a function of a built program keeps variables where the arguments of its calls go.

SBF passes the sixth and later arguments of a call at the very end of the caller's own 4 KB stack
frame. If the caller's variables reach that far, the call silently overwrites them; the build says
nothing. The first of these arguments takes the last 8 bytes, the next one the 8 before, and so on. A
caller only writes them, so a read, or a pointer to the place, means a variable.

Usage: check-frames.py <llvm-objdump> <unstripped program.so>...
"""

import re
import subprocess
import sys

FRAME = 4096
FUNCTION = re.compile(r"^[0-9a-f]+ <(.*)>:$")
READ = re.compile(r"= \*\(u\d+ \*\)\(r10 - 0x([0-9a-f]+)\)$")
WRITE = re.compile(r"\(r10 - 0x([0-9a-f]+)\) = ")
COPY = re.compile(r"(r\d) = r10$")
OFFSET = re.compile(r"(r\d) \+= -0x([0-9a-f]+)$")


def stack_use(code):
    """For each function, the places it writes to and those that hold variables: bytes below r10, in eights."""
    functions, current, copied = {}, None, None
    for line in code.splitlines():
        if start := FUNCTION.match(line):
            # Labels inside a function look the same.
            if not start[1].startswith("LBB"):
                current = functions.setdefault(start[1], (set(), set()))
            continue
        if current is None:
            continue
        written, variables = current
        if write := WRITE.search(line):
            written.add(place(write[1]))
        if read := READ.search(line):
            variables.add(place(read[1]))
        offset = OFFSET.search(line)
        if offset and offset[1] == copied:
            variables.add(place(offset[2]))
        copy = COPY.search(line)
        copied = copy[1] if copy else None
    return functions


def place(offset):
    return (int(offset, 16) + 7) // 8 * 8


def overwritten(written, variables):
    """A variable that the arguments reach: nothing unused lies between it and the end of the frame."""
    if max(variables, default=0) > FRAME:
        return max(variables)
    at = FRAME
    while at in written or at in variables:
        if at in variables:
            return at
        at -= 8
    return None


def full_frames(code):
    functions = stack_use(code)
    # A program without symbols would pass unseen.
    if len(functions) < 100:
        sys.exit(f"only {len(functions)} functions found; is the program stripped?")
    return {name: at for name, use in functions.items() if (at := overwritten(*use))}


def main():
    objdump, *programs = sys.argv[1:]
    failed = not programs
    for program in programs:
        command = [objdump, "-d", "-C", "--no-show-raw-insn", program]
        code = subprocess.run(command, check=True, capture_output=True, text=True).stdout
        for function, at in full_frames(code).items():
            print(f"::error::{program}: {function} keeps a variable {at} bytes deep in a {FRAME}-byte frame; split it")
            failed = True
    if failed:
        sys.exit(1)
    print(f"{len(programs)} programs: no function keeps a variable where the arguments of its calls go")


if __name__ == "__main__":
    main()
