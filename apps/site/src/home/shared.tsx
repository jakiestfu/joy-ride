import { Button, Kbd, KbdGroup } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon } from '@phosphor-icons/react';
import type { ReactNode, RefObject } from 'react';
import type { HomeLiquid } from './liquids';

export type HomeContentProps = {
  theme: 'light' | 'dark';
  onTheme: () => void;
  driveEnabled: boolean;
  muted: boolean;
  showHint: boolean;
  onDriveHere: (surface: HTMLElement) => void;
  onEmbed: () => void;
  onMute: () => void;
  onReset: () => void;
  onClear: () => void;
  resetKey: number;
  emitter: HomeLiquid;
  onEmitterChange: (liquid: HomeLiquid) => void;
  onEjectLiquid: () => void;
  onDebrisGust: (target: Element) => void;
  onDebrisReset: (target: Element) => void;
  spawnRef: RefObject<HTMLDivElement | null>;
  surfaceRef: RefObject<HTMLElement | null>;
};

export function SectionHeading({
  id,
  number,
  title,
  children,
  action,
}: {
  id: string;
  number: string;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="home-section-heading">
      <div className="home-section-copy">
        <span className="home-index" aria-hidden="true">
          {number}
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          <p>{children}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

export function CodeDisclosure({
  label = 'View the code',
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <details className="home-code-disclosure" data-jr-ui="">
      <summary>{label}</summary>
      <div className="home-code-disclosure-content">{children}</div>
    </details>
  );
}

export function DriveHere({
  target,
  onDriveHere,
}: {
  target: RefObject<HTMLElement | null>;
  onDriveHere: HomeContentProps['onDriveHere'];
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => target.current && onDriveHere(target.current)}
    >
      Drive here <ArrowUpRightIcon />
    </Button>
  );
}

export function Key({ children }: { children: ReactNode }) {
  if (typeof children === 'string' && children.includes('/'))
    return (
      <KbdGroup>
        {children.split('/').map((key, index) => (
          <span key={key.trim()} className="inline-flex items-center gap-1">
            {index > 0 && <span aria-hidden="true">/</span>}
            <Kbd className="home-key">{key.trim()}</Kbd>
          </span>
        ))}
      </KbdGroup>
    );
  return <Kbd className="home-key">{children}</Kbd>;
}
