import { useUiStore } from '../store/uiStore';
import { cn } from '../lib/cn';

export function Toasts() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn('toast', toast.kind !== 'info' && toast.kind)}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          onClick={() => dismiss(toast.id)}
          title="Нажмите, чтобы скрыть"
        >
          <span className="toast-dot" />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
