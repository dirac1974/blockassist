// expo-secure-store mock — in-memory key/value store for tests; records the options used.

export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

export type KeychainAccessibilityConstant = number;
export interface SecureStoreOptions {
  keychainService?: string;
  requireAuthentication?: boolean;
  keychainAccessible?: KeychainAccessibilityConstant;
}

const store = new Map<string, string>();
const lastOptions = new Map<string, SecureStoreOptions | undefined>();

export const setItemAsync = async (key: string, value: string, options?: SecureStoreOptions): Promise<void> => {
  store.set(key, value);
  lastOptions.set(key, options);
};
export const getItemAsync = async (key: string, _options?: SecureStoreOptions): Promise<string | null> => {
  return store.get(key) ?? null;
};
export const deleteItemAsync = async (key: string, _options?: SecureStoreOptions): Promise<void> => {
  store.delete(key);
};
export const isAvailableAsync = async (): Promise<boolean> => true;

export const __lastWriteOptions = (key: string): SecureStoreOptions | undefined => lastOptions.get(key);
export const __reset = (): void => {
  store.clear();
  lastOptions.clear();
};
