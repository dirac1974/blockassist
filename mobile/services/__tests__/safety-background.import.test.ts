import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

describe('safety task definition', () => {
  it('defines the task when the module is imported (no call needed)', async () => {
    vi.resetModules();
    const TaskManager = await import('expo-task-manager');
    expect(TaskManager.isTaskDefined('blockassist.safety.background-tick')).toBe(false);
    const mod = await import('../safety-background');
    expect(TaskManager.isTaskDefined(mod.SAFETY_BACKGROUND_TASK)).toBe(true);
  });

  it('the root layout imports the module so a headless launch defines it', () => {
    const layout = readFileSync(resolve(here, '../../app/_layout.tsx'), 'utf8');
    expect(layout).toMatch(/^import '\.\.\/services\/safety-background';$/m);
  });
});
