import type { ReactNode } from 'react';
import type { IconName } from './icons';
import { Icon } from './icons';

interface EmptyStateProps {
  icon: IconName;
  title: string;
  text?: string;
  actions?: ReactNode;
}

export function EmptyState({ icon, title, text, actions }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon name={icon} size={32} />
      </div>
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}
