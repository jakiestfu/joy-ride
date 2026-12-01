import { useRef, type ReactNode } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import {
  objectEyebrowClassName,
  demoHintClassName,
  exampleRowClassName,
  CodeDisclosure,
  DriveHere,
  type HomeContentProps,
} from './shared';

export function PlaygroundExample({
  id,
  index,
  kind,
  title,
  description,
  code,
  language = 'html',
  hint,
  children,
  onDriveHere,
  demoLabel = 'Live HTML',
  controls,
}: {
  id: string;
  index: string;
  kind: string;
  title: string;
  description: string;
  code: string;
  language?: 'html' | 'javascript';
  hint: ReactNode;
  children: ReactNode;
  onDriveHere: HomeContentProps['onDriveHere'];
  demoLabel?: string;
  controls?: ReactNode;
}) {
  const entry = useRef<HTMLDivElement>(null);
  const snippet = (
    <CodeBlock
      title={`${id}.${language === 'html' ? 'html' : 'js'}`}
      language={language}
      code={code}
      compact
      wrap
      maxHeight={480}
    />
  );
  return (
    <article
      className={exampleRowClassName}
      id={`example-${id}`}
      aria-labelledby={`example-${id}-heading`}
    >
      <div className="home-object-explanation min-w-0 [&_.joy-code-block]:m-0" data-jr-ui="">
        <span className={objectEyebrowClassName}>
          <span className="text-primary">{index}</span>
          {kind}
        </span>
        <h3
          id={`example-${id}-heading`}
          className="[margin:0_0_12px] text-[clamp(23px,_2.5vw,_29px)] font-semibold leading-[1.2] tracking-[-0.035em]"
        >
          {title}
        </h3>
        <p className="[margin:0_0_20px] text-sm leading-[1.75] text-muted-foreground max-w-[52ch] max-[760px]:max-w-[none]">
          {description}
        </p>
        {controls}
        {code.split('\n').length > 6 || code.length > 280 ? (
          <CodeDisclosure>{snippet}</CodeDisclosure>
        ) : (
          snippet
        )}
      </div>
      <div
        className={`home-object-demo relative min-w-0 border border-border rounded-[12px] [background:color-mix(in_srgb,_var(--muted)_38%,_var(--background))] overflow-visible  ${id === 'paint' ? '[&_.home-object-entry]:top-28' : ''}  `}
      >
        <div className="flex items-center justify-between gap-3 py-[14px] px-[18px]" data-jr-ui="">
          <span className="text-muted-foreground font-mono text-[9px] uppercase tracking-[0.12em]">
            {demoLabel}
          </span>
          <DriveHere target={entry} onDriveHere={onDriveHere} />
        </div>
        <div className="relative min-h-[250px] grid [place-items:center] py-10 px-[22px] [background-image:radial-gradient(_color-mix(in_srgb,_var(--foreground)_10%,_transparent)_0.65px,_transparent_0.65px_)] [background-size:20px_20px] max-[760px]:min-h-[245px] max-[760px]:px-4">
          <div
            ref={entry}
            className="home-object-entry absolute left-[26px] [top:calc(50%_+_10px)] w-[1px] h-[1px]"
            aria-hidden="true"
          />
          {children}
        </div>
        <div className={demoHintClassName} data-jr-ui="">
          {hint}
        </div>
      </div>
    </article>
  );
}
