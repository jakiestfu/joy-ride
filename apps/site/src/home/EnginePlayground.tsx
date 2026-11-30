import { SiteTexture } from '../components/SiteTexture';
import { useRef, useState } from 'react';
import { CodeBlock } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { CodeDisclosure, DriveHere, Key, SectionHeading, type HomeContentProps } from './shared';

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
    <section id="engine" className="home-section" aria-labelledby="engine-heading">
      <SectionHeading id="engine-heading" number="07" title="Driving">
        Try donuts, drifts, and burnouts. Leave tire marks and smoke as you find your own way
        around.
      </SectionHeading>
      <div className="home-object-rows">
        <article className="home-object-row" aria-labelledby="engine-driving-heading">
          <div className="home-object-explanation" data-jr-ui="">
            <span className="home-object-eyebrow">
              <span>07.1</span>Handling & tire smoke
            </span>
            <h3 id="engine-driving-heading">Handling & tire smoke</h3>
            <p>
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
          <div className="home-object-demo home-engine-driving">
            <div className="home-object-demo-toolbar" data-jr-ui="">
              <span>Your current ride</span>
              <DriveHere target={entry} onDriveHere={props.onDriveHere} />
            </div>
            <SiteTexture
              texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
              className="home-engine-floor"
            >
              <div ref={entry} className="home-engine-entry" aria-hidden="true" />
              <span className="home-engine-circle" aria-hidden="true" />
              <span className="home-engine-floor-label" data-jr-ui="">
                Try a maneuver
              </span>
            </SiteTexture>
            <div
              className="home-engine-maneuvers"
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
            <div className="home-object-demo-hint" data-jr-ui="">
              <div className="home-engine-keys">
                {selected.keys.map((key) => (
                  <Key key={key}>{key}</Key>
                ))}
              </div>
              {selected.instruction}
            </div>
          </div>
        </article>
      </div>
      <div className="home-engine-links" data-jr-ui="">
        <a href="#liquids">Liquid recipes ↗</a>
        <a href="#features">Sound, lighting & more ↗</a>
      </div>
    </section>
  );
}
