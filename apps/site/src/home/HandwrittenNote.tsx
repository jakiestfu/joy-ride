import type { ReactNode } from 'react';

export function HandwrittenNote({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`home-hand-note ${className}`} data-jr-ui="">
      <span className="home-hand-note-text">{children}</span>
    </span>
  );
}
