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
    <div className="flex items-start justify-between gap-7 mb-[26px] max-[760px]:gap-3 max-[760px]:items-start max-[760px]:flex-wrap max-[760px]:mb-5 max-[760px]:[&>button]:ml-6">
      <div className="flex gap-4 max-w-195 max-[760px]:gap-[10px]">
        <span
          className="text-foreground font-mono text-[11px] pt-[7px] max-[760px]:text-[9px]"
          aria-hidden="true"
        >
          {number}
        </span>
        <div>
          <h2
            id={id}
            className="text-[clamp(24px,_3vw,_31px)] leading-[1.2] font-[550] tracking-[-0.045em] [margin:0_0_10px] [text-wrap:balance] max-[760px]:text-[25px]"
          >
            {title}
          </h2>
          <p className="text-sm leading-[1.75] text-muted-foreground max-w-165 m-0 max-[760px]:text-sm">
            {children}
          </p>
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
    <details
      className="min-w-0 mt-[18px] border-t border-border [&>summary::marker]:text-muted-foreground [&>summary:focus-visible]:[outline:2px_solid_var(--foreground)] [&>summary:focus-visible]:[outline-offset:4px]"
      data-jr-ui=""
    >
      <summary className="w-fit py-[14px] px-0 cursor-pointer text-xs font-medium">{label}</summary>
      <div className="min-w-0 pb-3 [&>.home-code-pair]:mt-1 [&>.home-example-code]:mt-1">
        {children}
      </div>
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
            <Kbd className="home-key inline-flex items-center justify-center min-w-[23px] py-[2px] px-[5px] [border:1px_solid_color-mix(in_srgb,_var(--foreground)_12%,_transparent)] rounded-[4px] [background:color-mix(in_srgb,_var(--foreground)_4%,_transparent)] font-mono text-[10px] text-foreground shadow-[0_1px_0_color-mix(in_srgb,_var(--foreground)_9%,_transparent)] whitespace-nowrap max-[760px]:text-[9px] max-[760px]:min-w-[19px]">
              {key.trim()}
            </Kbd>
          </span>
        ))}
      </KbdGroup>
    );
  return (
    <Kbd className="home-key inline-flex items-center justify-center min-w-[23px] py-[2px] px-[5px] [border:1px_solid_color-mix(in_srgb,_var(--foreground)_12%,_transparent)] rounded-[4px] [background:color-mix(in_srgb,_var(--foreground)_4%,_transparent)] font-mono text-[10px] text-foreground shadow-[0_1px_0_color-mix(in_srgb,_var(--foreground)_9%,_transparent)] whitespace-nowrap max-[760px]:text-[9px] max-[760px]:min-w-[19px]">
      {children}
    </Kbd>
  );
}

export const sectionClassName =
  'mt-22 [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] max-[760px]:mt-15';

export const exampleRowClassName =
  'grid grid-cols-[minmax(0,_0.95fr)_minmax(0,_1.05fr)] [gap:clamp(24px,_4vw,_56px)] py-[38px] px-0 border-t border-border items-center [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] min-[761px]:[&:nth-child(even)_.home-object-explanation]:[grid-column:2] min-[761px]:[&:nth-child(even)_.home-object-explanation]:[grid-row:1] min-[761px]:[&:nth-child(even)_.home-object-demo]:[grid-column:1] min-[761px]:[&:nth-child(even)_.home-object-demo]:[grid-row:1] max-[760px]:grid-cols-[minmax(0,_1fr)] max-[760px]:gap-5 max-[760px]:py-[30px]';

export const demoHintClassName =
  'home-object-demo-hint border-t border-border py-[14px] px-[18px] text-muted-foreground text-xs leading-[1.8] [&_.home-key]:mx-[2px]';

export const objectEyebrowClassName =
  'home-object-eyebrow flex gap-3 items-center font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground mb-[14px]';
