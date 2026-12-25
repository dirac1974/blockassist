// Fetches rides.so and jury.so from the test run named in programs/programs.json, with GitHub's own tool (gh), and keeps
// them only if they are exactly the files whose SHA-256 is written there. They are not in the repository.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../programs/', import.meta.url));
const { run, repository, sha256 } = JSON.parse(readFileSync(join(folder, 'programs.json'), 'utf8'));
const names = Object.keys(sha256);
const fits = (file, name) => existsSync(file) && createHash('sha256').update(readFileSync(file)).digest('hex') === sha256[name];
const stop = (...lines) => { console.error(`\n${lines.join('\n')}\n`); process.exit(1); };

if (names.every((name) => fits(join(folder, `${name}.so`), name))) {
  console.log('The rides and jury programs are here and are the right ones.');
  process.exit(0);
}
if (spawnSync('gh', ['--version']).status !== 0) {
  stop("The rides and jury programs are missing, and so is GitHub's tool that fetches them.", 'Get it from https://cli.github.com, run "gh auth login", and run this again.');
}
const fresh = mkdtempSync(join(folder, 'new-'));
process.on('exit', () => rmSync(fresh, { recursive: true, force: true }));
const { status } = spawnSync('gh', ['run', 'download', String(run), '--repo', repository, '--name', 'programs', '--dir', fresh], { stdio: 'inherit' });
if (status !== 0) stop(`Test run ${run} could not be fetched. GitHub keeps these files for a limited time; then a newer run has to be written into programs/programs.json.`);
const wrong = names.filter((name) => !fits(join(fresh, `${name}.so`), name));
if (wrong.length > 0) stop(`These are not the expected files: ${wrong.join(', ')}. Nothing was kept.`);
for (const name of names) writeFileSync(join(folder, `${name}.so`), readFileSync(join(fresh, `${name}.so`)));
console.log(`The rides and jury programs of test run ${run} are here.`);
