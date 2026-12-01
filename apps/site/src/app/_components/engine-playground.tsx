import { SiteTexture } from '@joy-ride/ui/controls';
import { useRef, useState } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button } from '@joy-ride/ui/controls';
import {
  objectEyebrowClassName,
  demoHintClassName,
  exampleRowClassName,
  sectionClassName,
  CodeDisclosure,
  DriveHere,
  Key,
  SectionHeading,
  type HomeContentProps,
} from './shared';

const maneuvers = {
  Donuts: {
    keys: ['W', 'A / D'],
    instruction: 'Hold throttle and full steering to draw a circle.',
    recipe: 'drift: { entrySpeedMps: 4.5, slipAngleRad: 0.3 }',
  },
  Burnouts: {
    keys: ['W', 'S', 'Shift'],
    instruction:
      'From a stop, hold gas and brake (W + S or W + Space). Add Shift for faster tire spin, then release the brake to launch.',
    recipe: 'launch: { burnoutRampSeconds: 1.2, chargedSpinSeconds: 2 }',
  },
  Boosting: {
    keys: ['W', 'Shift'],
    instruction: 'Get moving, then hold Shift to boost.',
    recipe: 'driveBoost: { gainMps: 5.2, durationSeconds: 2.6 }',
  },
  Drifting: {
    keys: ['W', 'A / D', 'Space'],
    instruction: 'Steer into a corner and tap the handbrake. Countersteer to hold the slide.',
    recipe: 'drift: { entrySpeedMps: 4.5, slipAngleRad: 0.3 }',
  },
} as const;

export function EnginePlayground({ props }: { props: HomeContentProps }) {
  const [maneuver, setManeuver] = useState<keyof typeof maneuvers>('Donuts');
  const entry = useRef<HTMLDivElement>(null);
  const selected = maneuvers[maneuver];
  return (
    <section id="engine" className={sectionClassName} aria-labelledby="engine-heading">
      <SectionHeading id="engine-heading" number="07" title="Driving">
        Try donuts, drifts, and burnouts. Leave tire marks and smoke as you find your own way
        around.
      </SectionHeading>
      <div className="mt-9 max-[760px]:mt-6">
        <article className={exampleRowClassName} aria-labelledby="engine-driving-heading">
          <div className="home-object-explanation min-w-0 [&_.joy-code-block]:m-0" data-jr-ui="">
            <span className={objectEyebrowClassName}>
              <span className="text-primary">07.1</span>Handling & tire smoke
            </span>
            <h3
              id="engine-driving-heading"
              className="[margin:0_0_12px] text-[clamp(23px,_2.5vw,_29px)] font-semibold leading-[1.2] tracking-[-0.035em]"
            >
              Handling & tire smoke
            </h3>
            <p className="[margin:0_0_20px] text-sm leading-[1.75] text-muted-foreground max-w-[52ch] max-[760px]:max-w-[none]">
              Try a maneuver with your current car. Tire smoke follows its motion and flows around
              walls.
            </p>
            <CodeDisclosure label="Tune the handling">
              <CodeBlock
                title="handling.js"
                language="javascript"
                compact
                wrap
                code={`const kit = JoyRide.define({\n  vehicles: {\n    'my-car': {\n      base: 'porsche-911-997',\n      ${selected.recipe},\n    },\n  },\n});\n\nJoyRide.mount({\n  definitions: kit,\n  player: { vehicle: 'my-car' },\n});`}
              />
            </CodeDisclosure>
          </div>
          <div className="home-object-demo relative min-w-0 border border-border rounded-[12px] [background:color-mix(in_srgb,_var(--muted)_38%,_var(--background))] overflow-visible">
            <div
              className="flex items-center justify-between gap-3 py-[14px] px-[18px]"
              data-jr-ui=""
            >
              <span className="text-muted-foreground font-mono text-[9px] uppercase tracking-[0.12em]">
                Your current ride
              </span>
              <DriveHere target={entry} onDriveHere={props.onDriveHere} />
            </div>
            <SiteTexture
              texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
              className="relative min-h-[330px] grid [place-items:center]"
            >
              <div
                ref={entry}
                className="absolute left-[50%] top-[50%] w-[1px] h-[1px]"
                aria-hidden="true"
              />
              <span
                className="w-[230px] [aspect-ratio:1] [border:1px_dashed_color-mix(in_srgb,_var(--foreground)_18%,_transparent)] rounded-full pointer-events-none"
                aria-hidden="true"
              />
              <span
                className="absolute bottom-[18px] font-mono text-[10px] text-muted-foreground"
                data-jr-ui=""
              >
                Try a maneuver
              </span>
            </SiteTexture>
            <div
              className="flex flex-wrap gap-[10px] p-[18px]"
              role="group"
              aria-label="Driving technique"
              data-jr-ui=""
            >
              {(Object.keys(maneuvers) as (keyof typeof maneuvers)[]).map((name) => (
                <Button
                  key={name}
                  size="sm"
                  variant={maneuver === name ? 'default' : 'secondary'}
                  onClick={() => setManeuver(name)}
                  aria-pressed={maneuver === name}
                >
                  {name}
                </Button>
              ))}
            </div>
            <div className={demoHintClassName} data-jr-ui="">
              <div className="flex gap-[6px] mb-2">
                {selected.keys.map((key) => (
                  <Key key={key}>{key}</Key>
                ))}
              </div>
              {selected.instruction}
            </div>
          </div>
        </article>
      </div>
      <div
        className="flex flex-wrap [gap:12px_28px] pt-6 text-[13px] text-muted-foreground [&_a:hover]:text-foreground [&_a:hover]:underline [&_a:hover]:[text-underline-offset:4px]"
        data-jr-ui=""
      >
        <a href="#liquids">Liquid recipes ↗</a>
        <a href="#features">Sound, lighting & more ↗</a>
      </div>
    </section>
  );
}
