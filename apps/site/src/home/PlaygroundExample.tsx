import { useRef, type ReactNode } from 'react';
import { CodeBlock } from '@joy-ride/ui';
import { CodeDisclosure, DriveHere, type HomeContentProps } from './shared';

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
      className="home-object-row"
      id={`example-${id}`}
      aria-labelledby={`example-${id}-heading`}
    >
      <div className="home-object-explanation" data-jr-ui="">
        <span className="home-object-eyebrow">
          <span>{index}</span>
          {kind}
        </span>
        <h3 id={`example-${id}-heading`}>{title}</h3>
        <p>{description}</p>
        {controls}
        {code.split('\n').length > 6 || code.length > 280 ? (
          <CodeDisclosure>{snippet}</CodeDisclosure>
        ) : (
          snippet
        )}
      </div>
      <div className={`home-object-demo home-object-demo-${id}`}>
        <div className="home-object-demo-toolbar" data-jr-ui="">
          <span>{demoLabel}</span>
          <DriveHere target={entry} onDriveHere={onDriveHere} />
        </div>
        <div className="home-object-demo-body">
          <div ref={entry} className="home-object-entry" aria-hidden="true" />
          {children}
        </div>
        <div className="home-object-demo-hint" data-jr-ui="">
          {hint}
        </div>
      </div>
    </article>
  );
}
