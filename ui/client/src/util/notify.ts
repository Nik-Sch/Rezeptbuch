import { notifications, NotificationData } from '@mantine/notifications';

export type Intent = 'none' | 'primary' | 'success' | 'warning' | 'danger';

const intentColor: Record<Intent, string> = {
  none: 'gray',
  primary: 'blue',
  success: 'green',
  warning: 'orange',
  danger: 'red',
};

/** Shows a notification; a given `id` is shown only once at a time. Returns its id. */
export function notify({ intent = 'none', ...data }: NotificationData & { intent?: Intent }) {
  return notifications.show({ color: intentColor[intent], ...data });
}
