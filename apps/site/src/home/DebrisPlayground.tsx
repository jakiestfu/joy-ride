import { SiteTexture } from '../components/SiteTexture';
import { useRef, useState } from 'react';
import { CodeBlock } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { debrisAnchors, type DebrisAnchor, type DebrisKind } from '@joy-ride/game/debris';
import { DebrisSpecimen } from './DebrisSpecimen';
import { CodeDisclosure, DriveHere, SectionHeading, type HomeContentProps } from './shared';

const materials: { value: DebrisKind | 'all'; name: string; note: string }[] = [
  {
    value: 'all',
    name: 'Paper + leaves',
    note: 'A small mix of paper and leaves. Drive past to disturb it.',
  },
  {
    value: 'paper',
    name: 'Paper',
    note: 'Thin sheets lift, flutter, fold, and turn over before settling on either face.',
  },
  {
    value: 'leaf',
    name: 'Leaves',
    note: 'Curled leaves skid, spin, and briefly lift off the ground.',
  },
];
export function DebrisPlayground({ props }: { props: HomeContentProps }) {
  const [kind, setKind] = useState<DebrisKind | 'all'>('all');
  const [amount, setAmount] = useState(45);
  const [anchor, setAnchor] = useState<DebrisAnchor>('fill');
  const [seed, setSeed] = useState(31);
  const [pulse, setPulse] = useState(0);
  const target = useRef<HTMLDivElement>(null);
  const selected = materials.find((item) => item.value === kind)!;
  const options = `anchor: '${anchor}',\n  amount: ${amount},\n  ${kind === 'all' ? '// Paper and leaves by default.' : `kinds: ['${kind}'],`}\n  seed: ${seed},`;
  return (
    <section id="debris" className="home-section home-debris" aria-labelledby="debris-heading">
      <SectionHeading id="debris-heading" number="08" title="Debris">
        Scatter paper and leaves around an element. Drive past to disturb them.
      </SectionHeading>
      <div role="group" aria-label="Debris material" className="home-debris-materials">
        {materials.map((item) => (
          <Button
            key={item.value}
            variant="ghost"
            aria-pressed={item.value === kind}
            onClick={() => setKind(item.value)}
          >
            {item.value !== 'all' && (
              <DebrisSpecimen kind={item.value} pulse={pulse} dark={props.theme === 'dark'} />
            )}
            <span>{item.name}</span>
            <small>{item.value === 'all' ? 'Both materials' : 'Material preview'}</small>
          </Button>
        ))}
      </div>
      <SiteTexture
        texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
        className="home-debris-arena"
        data-jr-theme={props.theme}
      >
        <div className="home-debris-toolbar" data-jr-ui="" data-jr-foreground="">
          <span className="home-eyebrow">
            {kind === 'all' ? 'Both materials' : selected.name} / drive through or send a gust
          </span>
          <DriveHere target={target} onDriveHere={props.onDriveHere} />
        </div>
        <div className="home-debris-controls" data-jr-ui="" data-jr-foreground="">
          <label>
            Amount{' '}
            <input
              aria-label="Debris amount"
              type="range"
              min="15"
              max="180"
              step="5"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
            />
            <output>{amount}</output>
          </label>
          <label>
            Start position{' '}
            <select
              aria-label="Debris anchor"
              value={anchor}
              onChange={(e) => setAnchor(e.target.value as DebrisAnchor)}
            >
              {debrisAnchors.map((value) => (
                <option key={value} value={value}>
                  {value === 'fill' ? 'Across the element' : value.replaceAll('-', ' ')}
                </option>
              ))}
            </select>
          </label>
          <Button
            size="sm"
            onClick={() => {
              setPulse((value) => value + 1);
              if (target.current) props.onDebrisGust(target.current);
            }}
          >
            Send a gust
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => target.current && props.onDebrisReset(target.current)}
          >
            Reset pieces
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSeed((value) => value + 1)}>
            Rescatter
          </Button>
        </div>
        <div
          ref={target}
          className="home-debris-floor"
          data-jr-debris=""
          data-jr-debris-amount={amount}
          data-jr-debris-anchor={anchor}
          data-jr-debris-kinds={kind === 'all' ? undefined : kind}
          data-jr-debris-seed={seed}
          aria-label="Paper and leaves playground"
        />
        <div className="home-debris-caption" data-jr-ui="" data-jr-foreground="">
          <span className="home-eyebrow">Live airflow / {amount} pieces</span>
          <h3>{kind === 'all' ? 'Mixed debris' : selected.name}</h3>
          <p>{selected.note}</p>
        </div>
      </SiteTexture>
      <CodeDisclosure label="Add debris to your page">
        <div className="home-example-code" data-jr-ui="" data-jr-foreground="">
          <div>
            <h3>HTML</h3>
            <p>Choose where the pieces begin.</p>
            <CodeBlock
              compact
              wrap
              title="debris.html"
              language="html"
              code={`<div\n  data-jr-debris\n  data-jr-debris-anchor="${anchor}"\n  data-jr-debris-amount="${amount}"${kind === 'all' ? '' : `\n  data-jr-debris-kinds="${kind}"`}\n  data-jr-debris-seed="${seed}"\n>\n  Your content\n</div>`}
            />
          </div>
          <div>
            <h3>JavaScript</h3>
            <p>Scatter pieces, reset them, or remove them from your page.</p>
            <CodeBlock
              compact
              wrap
              title="debris.js"
              language="javascript"
              code={`await ride.ready;\nconst litter = ride.debris('.track', {\n  ${options}\n});\n\nlitter.gust({ x: 300, y: -65 });\nlitter.reset();\n// litter.dispose();`}
            />
          </div>
        </div>
      </CodeDisclosure>
    </section>
  );
}
