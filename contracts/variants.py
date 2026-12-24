# Temporary: finds out which part of draw_panel the SBF build breaks.
import re, sys
PANEL, DRAW = 'programs/jury/src/panel.rs', 'ride-core/src/draw.rs'


def edit(path, *pairs):
    s = open(path).read()
    for old, new in pairs:
        assert s.count(old) == 1, (s.count(old), old)
        s = s.replace(old, new)
    open(path, 'w').write(s)


mark = lambda n: f'msg!("mark {n}");\n    '
edit(PANEL,
     ('    let sha256 = |parts: &[&[u8]]|', '    ' + mark(1) + 'let sha256 = |parts: &[&[u8]]|'),
     ('    let parties = [', '    ' + mark(2) + 'let parties = ['),
     ('    let riders = draw.riders', '    ' + mark(3) + 'let riders = draw.riders'),
     ('    // Somebody in both lists', '    ' + mark(4) + '// Somebody in both lists'),
     ('    let panel = &mut accounts.panel;', '    ' + mark(5) + 'let panel = &mut accounts.panel;'),
     ('    panel.fifth_is_rider = ', '    ' + mark(6) + 'panel.fifth_is_rider = '),
     ('    Ok(PanelDrawn {', '    ' + mark(7) + 'Ok(PanelDrawn {'))
v = sys.argv[1]
if v == 'inline':
    edit(DRAW, ('    fn pick<const WANT', '    #[inline(always)]\n    fn pick<const WANT'))
if v == 'never':
    edit(DRAW, ('    fn pick<const WANT', '    #[inline(never)]\n    fn pick<const WANT'), ('    pub fn new(', '    #[inline(never)]\n    pub fn new('))
if v == 'dyn':
    s = open(DRAW).read()
    s = s.replace('mut barred: impl FnMut(u32) -> bool) -> Picks<WANT>', 'barred: &mut dyn FnMut(u32) -> bool) -> Picks<WANT>')
    s = s.replace('barred: impl FnMut(u32) -> bool) -> Picks<INVITES', 'mut barred: impl FnMut(u32) -> bool) -> Picks<INVITES')
    s = s.replace('count, barred)', 'count, &mut barred)').replace('|_| false)', '&mut |_| false)')
    open(DRAW, 'w').write(s)
if v == 'bytes':
    edit(DRAW, ('            let [a, b, c, d, e, f, g, h, ..] = hash;\n            let x = u64::from_le_bytes([a, b, c, d, e, f, g, h]);',
                '            let mut first = [0u8; 8];\n            first.copy_from_slice(&hash[..8]);\n            let x = u64::from_le_bytes(first);'))
