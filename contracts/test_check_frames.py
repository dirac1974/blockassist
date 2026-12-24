"""python3 test_check_frames.py"""

import importlib.util
import pathlib
import re
import unittest

here = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("check_frames", here / "check-frames.py")
check_frames = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_frames)
overwritten = check_frames.overwritten

# A call with three arguments on the stack, and a variable far away from them.
CALL = """
r1 = r10
r1 += -0x40
*(u64 *)(r10 - 0x1000) = r2
*(u64 *)(r10 - 0xff8) = r2
*(u64 *)(r10 - 0xff0) = r2
r5 = r10
call 0x7363
r1 = *(u64 *)(r10 - 0x40)
"""


def listing(*instructions):
    lines = "\n".join(instructions).split("\n")
    return "0000000000000100 <f>:\n" + "\n".join(f"     {i}:\t{line}" for i, line in enumerate(lines) if line)


class CheckFrames(unittest.TestCase):
    def test_the_draw_panel_that_crashed(self):
        # An excerpt of its disassembly: a call with two arguments on the stack, and later the
        # variables that it overwrote.
        code = (here / "tests" / "overwritten-frame.s").read_text()
        self.assertEqual(list(overwritten(code)), ["jury::jury::draw_panel::h355aee4fc8a52bbd"])
        # Also without the variables that lie beyond the end of the frame.
        inside = "\n".join(line for line in code.splitlines() if not re.search("0x1[12]..", line))
        self.assertEqual(overwritten(inside), {"jury::jury::draw_panel::h355aee4fc8a52bbd": 0x1000})

    def test_a_variable_next_to_the_arguments_is_fine(self):
        self.assertEqual(overwritten(listing(CALL)), {})
        self.assertEqual(overwritten(listing(CALL, "r1 = *(u64 *)(r10 - 0xfe8)")), {})
        self.assertEqual(overwritten(listing(CALL, "r1 = *(u64 *)(r10 - 0xff0)")), {"f": 0xFF0})

    def test_an_argument_that_was_left_out_still_counts(self):
        gap = CALL.replace("*(u64 *)(r10 - 0xff8) = r2\n", "")
        self.assertEqual(overwritten(listing(gap, "r1 = *(u64 *)(r10 - 0xff8)")), {"f": 0xFF8})
        self.assertEqual(overwritten(listing(gap, "r1 = *(u64 *)(r10 - 0xff0)")), {"f": 0xFF0})

    def test_a_pointer_made_in_several_steps(self):
        steps = ["r6 = r10", "r3 = 0x1", "r7 = r6", "r7 += -0xf00", "r3 += r4", "r7 += -0xf8"]
        self.assertEqual(overwritten(listing(CALL, *steps)), {"f": 0xFF8})
        through = ["r6 = r10", "r6 += -0xf00", "r3 = 0x1", "*(u64 *)(r6 - 0xf8) = r3"]
        self.assertEqual(overwritten(listing(CALL, *through)), {"f": 0xFF8})
        # The register was used for something else in between.
        self.assertEqual(overwritten(listing(CALL, "r6 = r10", "r6 = *(u64 *)(r1 + 0x8)", "r6 += -0xff8")), {})

    def test_a_frame_that_is_too_long(self):
        self.assertEqual(overwritten(listing(CALL, "r1 = *(u64 *)(r10 - 0x1008)")), {"f": 0x1008})

    def test_decimal_numbers(self):
        code = listing(CALL, "r1 = *(u64 *)(r10 - 0xff0)")
        for hexadecimal in ("0x1000", "0xff8", "0xff0", "0x40"):
            code = code.replace(hexadecimal, str(int(hexadecimal, 16)))
        self.assertEqual(overwritten(code), {"f": 0xFF0})

    def test_a_listing_that_shows_no_use_of_the_stack_is_refused(self):
        other_notation = listing("mov64 r1, r10", "add64 r1, -0x40", "stxdw [r10 - 0x1000], r2", "mov64 r5, r10", "call 0x7363")
        for code in ("", listing("r1 = 0x0", "exit"), other_notation, listing("r1 = *(u64 *)(r10 - 0x8)")):
            with self.assertRaises(ValueError):
                overwritten(code)
        for missing in ("r5 = r10\n", "r1 = *(u64 *)(r10 - 0x40)\n", "r1 += -0x40\n"):
            with self.assertRaises(ValueError):
                overwritten(listing(CALL.replace(missing, "")))


if __name__ == "__main__":
    unittest.main()
