// Builds townchain, the small chain program, from its source on this computer. Nothing is downloaded but Rust packages,
// each checked against Cargo.lock, and nothing is installed.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const town = fileURLToPath(new URL('..', import.meta.url));
const source = join(town, 'townchain');
const windows = process.platform === 'win32';
const binary = join(source, 'target/release', windows ? 'townchain.exe' : 'townchain');

const newest = Math.max(...['Cargo.toml', 'Cargo.lock', 'src/main.rs'].map((f) => statSync(join(source, f)).mtimeMs));
if (existsSync(binary) && statSync(binary).mtimeMs >= newest) process.exit(0);

const answers = (program, args) => {
  const { status, stdout } = spawnSync(program, args, { encoding: 'utf8' });
  return status === 0 ? stdout : null;
};
const stop = (...lines) => { console.error(`\n${lines.join('\n')}\n`); process.exit(1); };

if (answers('cargo', ['--version']) === null) {
  stop('The town cannot be built yet: Rust is missing on this computer.', 'Get it from https://rustup.rs, open a new window and run this again.');
}

const env = { ...process.env };
const args = ['build', '--release', '--locked'];
if (!windows) {
  if (['cc', 'clang', 'gcc'].every((c) => answers(c, ['--version']) === null)) {
    stop('The town cannot be built yet: a C compiler is missing on this computer.', 'On Linux install "build-essential", on a Mac run "xcode-select --install". Then run this again.');
  }
} else if (!hasVisualStudio()) {
  useUnpackedCompiler();
}

/** Microsoft's own compiler: Rust finds it by itself. */
function hasVisualStudio() {
  const finder = join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Microsoft Visual Studio/Installer/vswhere.exe');
  return existsSync(finder) && !!answers(finder, ['-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'])?.trim();
}

/** llvm-mingw, unpacked into a folder and not installed, together with Rust's GNU toolchain. */
function useUnpackedCompiler() {
  const given = process.env.TOWN_LLVM_MINGW ?? join(town, 'tools/llvm-mingw');
  const inside = existsSync(given) ? [given, ...readdirSync(given).map((d) => join(given, d))] : [];
  const bin = inside.map((d) => join(d, 'bin')).find((d) => existsSync(join(d, 'x86_64-w64-mingw32-clang.exe')));
  const toolchain = 'stable-x86_64-pc-windows-gnu';
  const rustc = answers('rustup', ['which', 'rustc', '--toolchain', toolchain])?.trim();
  if (!bin || !rustc) {
    stop(
      'The town cannot be built yet: a C compiler is missing on this computer. Either of these is enough.',
      '',
      '  A. Visual Studio Build Tools with "Desktop development with C++" (an installation).',
      '  B. Without installing: download llvm-mingw (the "ucrt-x86_64" zip) from',
      '     https://github.com/mstorsjo/llvm-mingw/releases and unpack it into town/tools/llvm-mingw,',
      '     or name the folder in TOWN_LLVM_MINGW.' + (bin ? '  (found)' : ''),
      `     Then run: rustup toolchain install ${toolchain} --profile minimal` + (rustc ? '  (found)' : ''),
      '',
      'Then run this again.',
    );
  }
  const linker = join(dirname(dirname(rustc)), 'lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained/x86_64-w64-mingw32-gcc.exe');
  env.CC_x86_64_pc_windows_gnu = join(bin, 'x86_64-w64-mingw32-clang.exe');
  env.AR_x86_64_pc_windows_gnu = join(bin, 'llvm-ar.exe');
  env.CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER = linker;
  const path = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  env[path] = [bin, env[path]].join(delimiter);
  args.unshift(`+${toolchain}`);
}

console.log('Building the chain program for this computer. The first time takes a few minutes.');
const built = spawnSync('cargo', args, { cwd: source, env, stdio: 'inherit' });
if (built.status !== 0 || !existsSync(binary)) {
  stop('The chain program could not be built. The reason is in the lines above.', `Your own Rust packages are in ${join(homedir(), '.cargo')}; nothing else was changed.`);
}
