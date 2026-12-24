"""Fails if a function of a built program comes close to filling its 4 KB stack frame.

SBF passes the sixth and later arguments of a call at the very end of the caller's own frame. If the
caller's variables reach that far, the call silently overwrites them, and the build says nothing. So
no function may use the part of the frame next to that area.

Usage: check-frames.py <llvm-objdump> <unstripped program.so>...
"""

import re
import subprocess
import sys

FRAME, ARGUMENTS, MARGIN = 4096, 64, 512
FUNCTION = re.compile(r"^[0-9a-f]+ <(.*)>:$")
SLOT = re.compile(r"\(r10 - 0x([0-9a-f]+)\)")
COPY = re.compile(r"(r\d) = r10$")
OFFSET = re.compile(r"(r\d) \+= -0x([0-9a-f]+)$")


def deep_functions(objdump, program):
    code = subprocess.run([objdump, "-d", "-C", "--no-show-raw-insn", program], check=True, capture_output=True, text=True).stdout
    found, function, copied, functions = {}, "", None, 0
    for line in code.splitlines():
        if start := FUNCTION.match(line):
            # Labels inside a function look the same.
            if not start[1].startswith(("LBB", ".L")):
                function, functions = start[1], functions + 1
            continue
        offsets = [int(offset, 16) for offset in SLOT.findall(line)]
        if (offset := OFFSET.search(line)) and offset[1] == copied:
            offsets.append(int(offset[2], 16))
        copy = COPY.search(line)
        copied = copy[1] if copy else None
        for offset in offsets:
            if FRAME - ARGUMENTS - MARGIN < offset <= FRAME - ARGUMENTS or offset > FRAME:
                found[function] = max(offset, found.get(function, 0))
    # A program without symbols would pass unseen.
    if functions < 100:
        sys.exit(f"{program}: only {functions} functions found; is it stripped?")
    return found


def main():
    objdump, *programs = sys.argv[1:]
    failed = False
    for program in programs:
        for function, offset in deep_functions(objdump, program).items():
            print(f"::error::{program}: {function} uses {offset} of {FRAME} bytes of stack; split it")
            failed = True
    if failed or not programs:
        sys.exit(1)
    print(f"{len(programs)} programs: no function comes within {ARGUMENTS + MARGIN} bytes of the end of its stack frame")


main()
