// expo-background-fetch mock — registrations live in the expo-task-manager mock.
import { __register, isTaskRegisteredAsync, unregisterTaskAsync as tmUnregister } from './expo-task-manager';

export enum BackgroundFetchResult {
  NoData = 1,
  NewData = 2,
  Failed = 3,
}

export enum BackgroundFetchStatus {
  Denied = 1,
  Restricted = 2,
  Available = 3,
}

export interface BackgroundFetchOptions {
  minimumInterval?: number;
  stopOnTerminate?: boolean;
  startOnBoot?: boolean;
}

export const getStatusAsync = async (): Promise<BackgroundFetchStatus> => BackgroundFetchStatus.Available;

export const registerTaskAsync = async (name: string, options: BackgroundFetchOptions = {}): Promise<void> => {
  __register(name, { ...options });
};

export const unregisterTaskAsync = async (name: string): Promise<void> => {
  if (!(await isTaskRegisteredAsync(name))) throw new Error(`Task '${name}' not found`);
  await tmUnregister(name);
};
