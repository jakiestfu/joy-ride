import { SiteTexture } from '../components/SiteTexture';
import { useRef } from 'react';
import { CodeBlock } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { homeLiquidDefinitions, homeLiquidId, liquidChoices, liquidDescriptions } from './liquids';
import { CodeDisclosure, DriveHere, Key, SectionHeading, type HomeContentProps } from './shared';

export function LiquidPlayground({ props }: { props: HomeContentProps }) {
  const entry = useRef<HTMLDivElement>(null);
  const name = homeLiquidId(props.emitter);
  const recipe = homeLiquidDefinitions[name];
  const label = props.emitter[0].toUpperCase() + props.emitter.slice(1);
  const code = `const kit = JoyRide.define({\n  liquids: {\n    '${name}': ${JSON.stringify(recipe, null, 2).replace(/\n/g, '\n    ')},\n  },\n});\n\nconst ride = JoyRide.mount({ definitions: kit });\nawait ride.ready;\nride.player.update({\n  slots: { 1: { action: 'eject', liquid: '${name}' } },\n});`;
  return (
    <section id="liquids" className="home-section" aria-labelledby="liquids-heading">
      <SectionHeading id="liquids-heading" number="05" title="Liquids">
        Spill oil, splash water, or mix paint with your tires. Pick a liquid, eject it, and drive
        back through the trail.
      </SectionHeading>
      <div
        className="home-liquid-selection"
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
      <div className="home-recipe-layout">
        <div className="home-object-explanation" data-jr-ui="">
          <span className="home-object-eyebrow">{label} recipe</span>
          <p>{liquidDescriptions[props.emitter]}</p>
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
        <div className="home-object-demo home-liquid-demo">
          <div className="home-object-demo-toolbar" data-jr-ui="">
            <span>Live liquid recipe</span>
            <DriveHere target={entry} onDriveHere={props.onDriveHere} />
          </div>
          <SiteTexture
            texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
            data-jr-theme={props.theme}
            className="home-recipe-floor"
          >
            <div ref={entry} className="home-object-entry" aria-hidden="true" />
            <div className="home-liquid-instruction" data-jr-ui="">
              <Key>1</Key>
              <strong>Hold to eject {label}</strong>
              <span>Drive back through the trail to coat your tires.</span>
            </div>
          </SiteTexture>
          <div className="home-object-demo-hint" data-jr-ui="">
            <Button variant="secondary" size="sm" onClick={props.onEjectLiquid}>
              Eject {label} now
            </Button>
            <span>Hold 1 while driving to leave a trail.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
