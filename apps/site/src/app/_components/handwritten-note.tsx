import type { ReactNode } from 'react';

export function HandwrittenNote({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`home-hand-note block pointer-events-none [font:600_24px/1.05_'Caveat',_'Segoe_Print',_cursive] tracking-[0] normal-case text-[color-mix(in_srgb,_var(--foreground)_76%,_transparent)] text-left  ${className}  `}
      data-jr-ui=""
    >
      <span className="home-hand-note-text block">{children}</span>
    </span>
  );
}
