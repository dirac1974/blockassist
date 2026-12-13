// expo-notifications mock — records scheduled notifications; tests can hook scheduling.

export interface NotificationRequestInput {
  content: { title?: string; body?: string; data?: Record<string, unknown> };
  trigger: unknown;
}

const scheduled: NotificationRequestInput[] = [];
let permissionRequests = 0;
let scheduleHook: ((req: NotificationRequestInput) => Promise<void> | void) | null = null;
let failSchedule = false;

export const requestPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => {
  permissionRequests++;
  return { status: 'granted', granted: true };
};
export const getPermissionsAsync = async (): Promise<{ status: string; granted: boolean }> => ({ status: 'granted', granted: true });

export const scheduleNotificationAsync = async (req: NotificationRequestInput): Promise<string> => {
  if (failSchedule) throw new Error('notifications unavailable');
  if (scheduleHook) await scheduleHook(req);
  scheduled.push(req);
  return `notif-${scheduled.length}`;
};

export const setNotificationHandler = (_handler: unknown): void => undefined;

export const __scheduled = (): NotificationRequestInput[] => [...scheduled];
export const __permissionRequests = (): number => permissionRequests;
export const __setScheduleHook = (fn: ((req: NotificationRequestInput) => Promise<void> | void) | null): void => {
  scheduleHook = fn;
};
export const __setFailSchedule = (v: boolean): void => {
  failSchedule = v;
};
export const __reset = (): void => {
  scheduled.length = 0;
  permissionRequests = 0;
  scheduleHook = null;
  failSchedule = false;
};
