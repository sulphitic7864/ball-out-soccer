import React, { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface StandardModalProps {
  open: boolean;
  title: string;
  description?: string;
  size?: 'standard' | 'wide';
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}

export const StandardModal: React.FC<StandardModalProps> = ({
  open,
  title,
  description,
  size = 'standard',
  onClose,
  footer,
  children,
}) => {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={`my-auto flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#111821] shadow-2xl ${
          size === 'wide' ? 'max-w-[min(96vw,80rem)]' : 'max-w-[min(96vw,48rem)]'
        }`}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg font-bold text-white sm:text-xl">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-xs leading-relaxed text-slate-400">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={`Close ${title}`}
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {children}
        </div>
        <footer className="shrink-0 border-t border-white/10 bg-[#111821] px-4 py-3 sm:px-6">
          {footer}
        </footer>
      </section>
    </div>
  );
};
