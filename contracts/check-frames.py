"""Looks for functions of a built program whose calls overwrite their own variables.

SBF passes the sixth and later arguments of a call in the caller's own 4 KB stack frame: the first of
them in the last 8 bytes, the next one in the 8 before, and so on, with r5 = r10 to say where they are.
If the caller keeps a variable there, the call silently destroys it; the build says nothing.

This is a heuristic. It reads the disassembly from top to bottom without following jumps, and takes
as variables whatever a function reads from its frame or points to. It can miss a case, and it can
object to a harmless one. test_check_frames.py holds the case that made draw_panel crash.

Usage: check-frames.py <llvm-objdump> <unstripped program.so>...
"""

import re
import subprocess
import sys
from collections import Counter

FRAME = 4096
NUMBER = r"(0x[0-9a-f]+|\d+)"
FUNCTION = re.compile(r"^[0-9a-f]+ <(.*)>:$")
LOAD = re.compile(rf"^(r\d+) = \*\(\w+ \*\)\((r\d+) ([+-]) {NUMBER}\)$")
STORE = re.compile(rf"^(?:lock )?\*\(\w+ \*\)\((r\d+) ([+-]) {NUMBER}\) \+?= ")
COPY = re.compile(r"^(r\d+) = (r\d+)$")
ADD = re.compile(rf"^(r\d+) \+= (-?){NUMBER}$")
OTHER = re.compile(r"^[rw](\d+) \S*= ?")
# A list of arguments longer than this is not plausible; a store further away belongs to a variable.
LONGEST_LIST = 16 * 8


class Function:
    def __init__(self):
        self.variables = set()  # bytes below r10
        self.arguments = 0  # length in bytes of its longest list of arguments on the stack
        self.pointers = {"r10": 0}  # registers that point into the frame, in bytes from r10
        self.stored = set()  # directly from r10, since the last call


def read(code):
    functions, seen, now = {}, Counter(), None
    for line in code.splitlines():
        if start := FUNCTION.match(line):
            # Labels inside a function look the same.
            if not start[1].startswith("LBB"):
                now = functions.setdefault(start[1], Function())
            continue
        if now and "\t" in line:
            step(now, line.split("\t", 1)[1].strip(), seen)
    return functions, seen


def step(f, instruction, seen):
    if load := LOAD.match(instruction):
        target, base, sign, number = load.groups()
        if base in f.pointers:
            f.variables.add(-f.pointers[base] - signed(sign, number))
            seen["reads"] += 1
        f.pointers.pop(target, None)
    elif store := STORE.match(instruction):
        base, sign, number = store.groups()
        if base in f.pointers:
            depth = -f.pointers[base] - signed(sign, number)
            seen["writes"] += 1
            # Arguments are written from r10 itself. Through a pointer it is a variable.
            (f.stored if base == "r10" else f.variables).add(depth)
    elif instruction.startswith("call"):
        if f.pointers.get("r5") == 0:
            seen["lists of arguments"] += 1
            list_ = [FRAME - depth + 8 for depth in f.stored if FRAME - LONGEST_LIST < depth <= FRAME]
            # Up to the deepest one, also if the compiler left out some in between.
            f.arguments = max([f.arguments, *list_])
        f.stored = set()
        for register in ("r0", "r1", "r2", "r3", "r4", "r5"):
            f.pointers.pop(register, None)
    elif copy := COPY.match(instruction):
        target, source = copy.groups()
        if source in f.pointers:
            f.pointers[target] = f.pointers[source]
        else:
            f.pointers.pop(target, None)
    elif (add := ADD.match(instruction)) and add[1] in f.pointers:
        f.pointers[add[1]] += signed(add[2], add[3])
        f.variables.add(-f.pointers[add[1]])
        seen["pointers"] += 1
    elif other := OTHER.match(instruction):
        f.pointers.pop(f"r{other[1]}", None)


def signed(sign, number):
    return -int(number, 0) if sign == "-" else int(number, 0)


def overwritten(code):
    """{function: how deep its variable lies}. Raises if the listing was not understood."""
    functions, seen = read(code)
    for what in ("reads", "writes", "pointers", "lists of arguments"):
        if not seen[what]:
            raise ValueError(f"no {what} on the stack found: another notation?")
    found = {}
    for name, f in functions.items():
        hit = [depth for depth in f.variables if depth > FRAME - f.arguments]
        if hit:
            found[name] = max(hit)
    return found


def main():
    objdump, *programs = sys.argv[1:]
    failed = not programs
    for program in programs:
        command = [objdump, "-d", "-C", "--no-show-raw-insn", program]
        code = subprocess.run(command, check=True, capture_output=True, text=True).stdout
        try:
            found = overwritten(code)
        except ValueError as error:
            sys.exit(f"::error::{program}: {error}")
        for function, depth in found.items():
            print(f"::error::{program}: {function} keeps a variable {depth} bytes deep in a {FRAME}-byte frame; split it")
            failed = True
    if failed:
        sys.exit(1)
    print(f"{len(programs)} programs: found no variable where the arguments of a call go")


if __name__ == "__main__":
    main()
