import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { cn } from '../lib/cn';

export interface DropdownItem {
  label: string;
  icon?: IconName;
  onClick: () => void;
  danger?: boolean;
  hidden?: boolean;
}

interface DropdownMenuProps {
  items: DropdownItem[];
  label?: string;
  trigger?: ReactNode;
  buttonClassName?: string;
  align?: 'left' | 'right';
}

export function DropdownMenu({
  items,
  label = 'Действия',
  trigger,
  buttonClassName = 'icon-btn collection-more-btn',
  align = 'right'
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const visible = items.filter((item) => !item.hidden);
  if (visible.length === 0) return null;

  return (
    <div className="collection-menu-anchor" ref={rootRef}>
      <button
        type="button"
        className={buttonClassName}
        onClick={() => setOpen((value) => !value)}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        data-testid="page-menu-button"
      >
        {trigger ?? <Icon name="more" size={19} />}
      </button>
      {open && (
        <div className="dropdown" role="menu" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>
          {visible.map((item) => (
            <button
              key={item.label}
              type="button"
              className={cn('context-item', item.danger && 'danger')}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.icon && <Icon name={item.icon} size={17} />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
