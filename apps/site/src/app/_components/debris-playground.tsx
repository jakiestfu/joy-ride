import { SiteTexture } from '@joy-ride/ui/controls';
import { useRef, useState } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button } from '@joy-ride/ui/controls';
import { debrisAnchors, type DebrisAnchor, type DebrisKind } from '@joy-ride/engine/debris';
import { DebrisSpecimen } from './debris-specimen';
import {
  sectionClassName,
  CodeDisclosure,
  DriveHere,
  SectionHeading,
  type HomeContentProps,
} from './shared';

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
    <section id="debris" className={sectionClassName} aria-labelledby="debris-heading">
      <SectionHeading id="debris-heading" number="08" title="Debris">
        Scatter paper and leaves around an element. Drive past to disturb them.
      </SectionHeading>
      <div
        role="group"
        aria-label="Debris material"
        className="grid grid-cols-[0.8fr_repeat(5,_1fr)] gap-[10px] mt-7 [&_button]:flex [&_button]:flex-col [&_button]:h-35 [&_button]:min-w-0 [&_button]:gap-[3px] [&_button]:[padding:6px_8px_14px] [&_button]:[border:1px_solid_var(--drive-line)] [&_button]:rounded-[12px] [&_button]:overflow-hidden [&_button]:bg-[var(--drive-bg)] [&_button:first-child]:justify-center [&_button_span]:text-xs [&_button_span]:font-semibold [&_button_small]:text-[9px] [&_button_small]:font-normal [&_button_small]:text-[var(--drive-muted)] [&_[aria-pressed=true]]:border-[var(--drive-accent)] [&_[aria-pressed=true]]:shadow-[inset_0_-2px_var(--drive-accent)] max-[760px]:grid-cols-[repeat(3,_1fr)] max-[760px]:gap-2 max-[760px]:[&_button]:h-[126px]"
      >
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
        className="grid [grid-template-rows:auto_auto_minmax(450px,_1fr)] relative mt-8 min-h-150 [border:1px_solid_var(--drive-line)] rounded-[24px] overflow-hidden max-[760px]:min-h-170"
        data-jr-theme={props.theme}
      >
        <div
          className="relative z-1 flex items-center gap-3 flex-wrap py-[18px] px-6 bg-[var(--drive-bg)] [border-bottom:1px_solid_var(--drive-line)] justify-between max-[760px]:px-[14px] max-[760px]:gap-2"
          data-jr-ui=""
          data-jr-foreground=""
        >
          <span className="home-eyebrow flex items-center gap-2 m-0 mb-4 text-muted-foreground text-[11px] font-semibold tracking-[0.12em] uppercase max-[760px]:text-[9px] max-[760px]:mb-3">
            {kind === 'all' ? 'Both materials' : selected.name} / drive through or send a gust
          </span>
          <DriveHere target={target} onDriveHere={props.onDriveHere} />
        </div>
        <div
          className="relative z-1 flex items-center flex-wrap py-[18px] px-6 bg-[var(--drive-bg)] [border-bottom:1px_solid_var(--drive-line)] gap-4 py-[10px] text-[11px] max-[760px]:px-[14px] max-[760px]:gap-2 [&_input[type=color]]:w-6 [&_input[type=color]]:h-6 [&_input[type=color]]:p-0 [&_input[type=color]]:[border:1px_solid_var(--drive-line)] [&_input[type=color]]:bg-transparent [&_input[type=color]]:rounded-[4px] [&_input[type=color]]:cursor-pointer"
          data-jr-ui=""
          data-jr-foreground=""
        >
          <label className="flex items-center gap-[10px]">
            Amount{' '}
            <input
              aria-label="Debris amount"
              type="range"
              min="15"
              max="180"
              step="5"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-[90px] [accent-color:var(--drive-accent)]"
            />
            <output className="w-6 tabular-nums">{amount}</output>
          </label>
          <label className="flex items-center gap-[10px]">
            Start position{' '}
            <select
              aria-label="Debris anchor"
              value={anchor}
              onChange={(e) => setAnchor(e.target.value as DebrisAnchor)}
              className="py-1 px-[6px] text-[inherit] bg-transparent [border:1px_solid_var(--drive-line)] rounded-[5px]"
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
          className="min-h-[450px]"
          data-jr-debris=""
          data-jr-debris-amount={amount}
          data-jr-debris-anchor={anchor}
          data-jr-debris-kinds={kind === 'all' ? undefined : kind}
          data-jr-debris-seed={seed}
          aria-label="Paper and leaves playground"
        />
        <div
          className="absolute bottom-[26px] left-[26px] max-w-[330px] pointer-events-none max-[760px]:left-5 max-[760px]:right-5 max-[760px]:bottom-6"
          data-jr-ui=""
          data-jr-foreground=""
        >
          <span className="home-eyebrow flex items-center gap-2 m-0 mb-4 text-muted-foreground text-[11px] font-semibold tracking-[0.12em] uppercase max-[760px]:text-[9px] max-[760px]:mb-3">
            Live airflow / {amount} pieces
          </span>
          <h3 className="my-2 mx-0 text-[clamp(26px,_3vw,_38px)] leading-[1.1] tracking-[-0.04em]">
            {kind === 'all' ? 'Mixed debris' : selected.name}
          </h3>
          <p className="m-0 text-xs leading-[1.65] text-[var(--drive-muted)]">{selected.note}</p>
        </div>
      </SiteTexture>
      <CodeDisclosure label="Add debris to your page">
        <div
          className="home-example-code grid grid-cols-[1fr_1fr] gap-8 mt-10 [&>:last-child]:[grid-column:1/-1] max-[760px]:grid-cols-1 max-[760px]:gap-6"
          data-jr-ui=""
          data-jr-foreground=""
        >
          <div>
            <h3 className="text-base font-semibold [margin:0_0_8px]">HTML</h3>
            <p className="text-[var(--drive-muted)] text-[13px] leading-[1.7] [margin:0_0_20px]">
              Choose where the pieces begin.
            </p>
            <CodeBlock
              compact
              wrap
              title="debris.html"
              language="html"
              code={`<div\n  data-jr-debris\n  data-jr-debris-anchor="${anchor}"\n  data-jr-debris-amount="${amount}"${kind === 'all' ? '' : `\n  data-jr-debris-kinds="${kind}"`}\n  data-jr-debris-seed="${seed}"\n>\n  Your content\n</div>`}
            />
          </div>
          <div>
            <h3 className="text-base font-semibold [margin:0_0_8px]">JavaScript</h3>
            <p className="text-[var(--drive-muted)] text-[13px] leading-[1.7] [margin:0_0_20px]">
              Scatter pieces, reset them, or remove them from your page.
            </p>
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
