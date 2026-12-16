export type ToastKind = 'success' | 'error' | 'info';

export interface ToastNotification {
  id: number;
  message: string;
  kind: ToastKind;
}

const TOAST_EVENT = 'ball-out:toast';
let nextToastId = 0;

export function notifyToast(message: string, kind: ToastKind = 'info'): void {
  const trimmedMessage = message.trim();
  if (!trimmedMessage || typeof window === 'undefined') return;

  const notification: ToastNotification = {
    id: ++nextToastId,
    message: trimmedMessage,
    kind,
  };
  window.dispatchEvent(new CustomEvent<ToastNotification>(TOAST_EVENT, {
    detail: notification,
  }));
}

export function notifyToastFromMessage(message: string): void {
  const isError =
    /\b(could not|unable to|failed|failure|error|invalid|expired|must|choose|enter|required|unavailable|cannot|can't|sign in|not found)\b/i.test(
      message
    );
  const isSuccess =
    /\b(saved|updated|published|created|sent|added|removed|generated|enabled|disabled|deleted|accepted|declined|logged|recorded|copied|refreshed|revoked|completed|reset|unlocked|imported|invited|approved|advanced|duplicated)\b/i.test(
      message
    );

  notifyToast(message, isError ? 'error' : isSuccess ? 'success' : 'info');
}

export const toastEventName = TOAST_EVENT;
