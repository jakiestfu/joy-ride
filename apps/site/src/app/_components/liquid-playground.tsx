import { SiteTexture } from '@joy-ride/ui/controls';
import { useRef } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button } from '@joy-ride/ui/controls';
import { homeLiquidDefinitions, homeLiquidId, liquidChoices, liquidDescriptions } from './liquids';
import {
  demoHintClassName,
  sectionClassName,
  CodeDisclosure,
  DriveHere,
  Key,
  SectionHeading,
  type HomeContentProps,
} from './shared';

export function LiquidPlayground({ props }: { props: HomeContentProps }) {
  const entry = useRef<HTMLDivElement>(null);
  const name = homeLiquidId(props.emitter);
  const recipe = homeLiquidDefinitions[name];
  const label = props.emitter[0].toUpperCase() + props.emitter.slice(1);
  const code = `const kit = JoyRide.define({\n  liquids: {\n    '${name}': ${JSON.stringify(recipe, null, 2).replace(/\n/g, '\n    ')},\n  },\n});\n\nconst ride = JoyRide.mount({ definitions: kit });\nawait ride.ready;\nride.player.update({\n  slots: { 1: { action: 'eject', liquid: '${name}' } },\n});`;
  return (
    <section id="liquids" className={sectionClassName} aria-labelledby="liquids-heading">
      <SectionHeading id="liquids-heading" number="05" title="Liquids">
        Spill oil, splash water, or mix paint with your tires. Pick a liquid, pour it, and drive
        back through the trail.
      </SectionHeading>
      <div
        className="flex flex-wrap gap-3 my-[30px]"
        data-jr-ui=""
        role="group"
        aria-label="Choose a liquid recipe"
      >
        {liquidChoices.map((liquid) => (
          <Button
            key={liquid}
            variant={props.emitter === liquid ? 'default' : 'secondary'}
            aria-pressed={props.emitter === liquid}
            onClick={() => props.onEmitterChange(liquid)}
          >
            {liquid[0].toUpperCase() + liquid.slice(1)}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,_1fr)_minmax(0,_1fr)] items-center [gap:clamp(24px,_4vw,_56px)] max-[760px]:grid-cols-[minmax(0,_1fr)]">
        <div
          className="home-object-explanation min-w-0 [&>h3]:[margin:0_0_12px] [&>h3]:text-[clamp(23px,_2.5vw,_29px)] [&>h3]:font-semibold [&>h3]:leading-[1.2] [&>h3]:tracking-[-0.035em] [&_.joy-code-block]:m-0"
          data-jr-ui=""
        >
          <span className="home-object-eyebrow flex gap-3 items-center font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground mb-[14px] [&>span]:text-primary">
            {label} recipe
          </span>
          <p className="[margin:0_0_20px] text-sm leading-[1.75] text-muted-foreground max-w-[52ch] max-[760px]:max-w-[none]">
            {liquidDescriptions[props.emitter]}
          </p>
          <CodeDisclosure label="View the liquid recipe">
            <CodeBlock
              title={`${props.emitter}.js`}
              language="javascript"
              code={code}
              compact
              wrap
              maxHeight={640}
            />
          </CodeDisclosure>
        </div>
        <div
          id="example-liquid"
          className="home-object-demo [&_.home-object-demo-hint]:flex [&_.home-object-demo-hint]:items-center [&_.home-object-demo-hint]:gap-3 [&_.home-object-demo-hint]:flex-wrap relative min-w-0 border border-border rounded-[12px] [background:color-mix(in_srgb,_var(--muted)_38%,_var(--background))] overflow-visible"
        >
          <div
            className="flex items-center justify-between gap-3 py-[14px] px-[18px]"
            data-jr-ui=""
          >
            <span className="text-muted-foreground font-mono text-[9px] uppercase tracking-[0.12em]">
              Live liquid recipe
            </span>
            <DriveHere target={entry} onDriveHere={props.onDriveHere} />
          </div>
          <SiteTexture
            texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
            data-jr-theme={props.theme}
            className="relative grid [place-items:center] min-h-95 p-6"
          >
            <div
              ref={entry}
              className="home-object-entry absolute left-[26px] [top:calc(50%_+_10px)] w-[1px] h-[1px]"
              aria-hidden="true"
            />
            <div
              className="grid [justify-items:center] gap-[14px] max-w-[250px] text-center [&>.home-key]:text-[28px] [&>.home-key]:py-2 [&>.home-key]:px-4"
              data-jr-ui=""
            >
              <Key>1</Key>
              <strong className="text-xl tracking-[-0.025em]">
                Hold to pour {label.toLowerCase()}
              </strong>
              <span className="text-[13px] leading-[1.6] text-muted-foreground">
                Drive back through the trail to coat your tires.
              </span>
            </div>
          </SiteTexture>
          <div className={demoHintClassName} data-jr-ui="">
            <Button variant="secondary" size="sm" onClick={props.onEjectLiquid}>
              Pour {label.toLowerCase()} now
            </Button>
            <span>Hold 1 while driving to leave a trail.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
