import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import {
  toastEventName,
  type ToastKind,
  type ToastNotification,
} from '../utils/toastNotifications.ts';

const toastStyles: Record<ToastKind, string> = {
  success: 'border-emerald-400/30 bg-[#111821] text-emerald-100',
  error: 'border-rose-400/30 bg-[#111821] text-rose-100',
  info: 'border-sky-300/30 bg-[#111821] text-slate-100',
};

const ToastIcon: React.FC<{ kind: ToastKind }> = ({ kind }) => {
  if (kind === 'success') return <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden="true" />;
  if (kind === 'error') return <AlertCircle className="h-5 w-5 text-rose-300" aria-hidden="true" />;
  return <Info className="h-5 w-5 text-sky-300" aria-hidden="true" />;
};

export const ToastNotifications: React.FC = () => {
  const [notifications, setNotifications] = useState<ToastNotification[]>([]);

  useEffect(() => {
    const timeouts = new Map<number, number>();
    const handleToast = (event: Event) => {
      const notification = (event as CustomEvent<ToastNotification>).detail;
      if (!notification?.message) return;

      setNotifications((current) => [...current, notification]);
      timeouts.set(
        notification.id,
        window.setTimeout(() => {
          setNotifications((current) => current.filter((entry) => entry.id !== notification.id));
          timeouts.delete(notification.id);
        }, 5000)
      );
    };
    window.addEventListener(toastEventName, handleToast);

    return () => {
      window.removeEventListener(toastEventName, handleToast);
      timeouts.forEach((timeoutId) => window.clearTimeout(timeoutId));
    };
  }, []);

  const dismiss = (id: number) => {
    setNotifications((current) => current.filter((entry) => entry.id !== id));
  };

  if (notifications.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-4 z-[200] flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2"
      aria-label="Notifications"
    >
      {notifications.map((notification) => (
        <div
          key={notification.id}
          role={notification.kind === 'error' ? 'alert' : 'status'}
          aria-live={notification.kind === 'error' ? 'assertive' : 'polite'}
          className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl backdrop-blur ${toastStyles[notification.kind]}`}
        >
          <ToastIcon kind={notification.kind} />
          <p className="min-w-0 flex-1 text-sm leading-relaxed">{notification.message}</p>
          <button
            type="button"
            onClick={() => dismiss(notification.id)}
            aria-label="Dismiss notification"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};
