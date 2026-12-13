// expo-task-manager mock — records definitions + registrations and lets tests fire tasks.

const definitions = new Map<string, (data?: unknown) => Promise<unknown> | unknown>();
const registered = new Map<string, Record<string, unknown>>();

export const defineTask = (name: string, executor: (data?: unknown) => Promise<unknown> | unknown): void => {
  definitions.set(name, executor);
};
export const isTaskDefined = (name: string): boolean => definitions.has(name);
export const isTaskRegisteredAsync = async (name: string): Promise<boolean> => registered.has(name);
export const getRegisteredTasksAsync = async (): Promise<Array<{ taskName: string; taskType: string; options: Record<string, unknown> }>> =>
  Array.from(registered.entries()).map(([taskName, options]) => ({ taskName, taskType: 'backgroundFetch', options }));
export const unregisterTaskAsync = async (name: string): Promise<void> => {
  registered.delete(name);
};

export const __register = (name: string, options: Record<string, unknown>): void => {
  if (!definitions.has(name)) throw new Error(`Task '${name}' is not defined`);
  registered.set(name, options);
};
export const __fire = async (name: string, data?: unknown): Promise<unknown> => {
  const fn = definitions.get(name);
  if (fn) return await fn(data);
  return undefined;
};
export const __reset = (): void => {
  definitions.clear();
  registered.clear();
};
