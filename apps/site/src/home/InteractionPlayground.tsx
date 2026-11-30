import { SiteTexture } from '../components/SiteTexture';
import { useEffect, useRef, useState } from 'react';
import { ArrowCounterClockwiseIcon, CursorClickIcon, ToggleRightIcon } from '@phosphor-icons/react';
import { CodeBlock } from '@joy-ride/ui';
import { Button, Tabs, TabsList, TabsTrigger } from '@joy-ride/ui/controls';
import type { TriggerPhase, PlaygroundTriggerDetail } from '@joy-ride/game/playground';
import { CodeDisclosure, SectionHeading, DriveHere, type HomeContentProps } from './shared';

const stateClasses = {
  'data-jr-trigger-entered-class': 'is-entered',
  'data-jr-trigger-dwelling-class': 'is-dwelling',
  'data-jr-trigger-success-class': 'is-success',
} as const;
const stops = [
  {
    id: 'home-collect',
    name: 'Collect',
    instruction: 'Stop inside to pick up',
    success: 'Parcel collected',
    parking: true,
  },
  {
    id: 'home-through',
    name: 'Pass through',
    instruction: 'Drive straight across',
    success: 'Checkpoint passed',
    parking: false,
  },
  {
    id: 'home-deliver',
    name: 'Deliver',
    instruction: 'Stop inside to finish',
    success: 'Delivery complete',
    parking: true,
  },
] as const;

export function InteractionPlayground({ props }: { props: HomeContentProps }) {
  const [clicks, setClicks] = useState(0),
    [checked, setChecked] = useState(false);
  const [order, setOrder] = useState<'ordered' | 'any'>('ordered'),
    [completed, setCompleted] = useState(0);
  const [phases, setPhases] = useState<Record<string, TriggerPhase>>({});
  const [collected, setCollected] = useState(0);
  const start = useRef<HTMLDivElement>(null),
    floor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = floor.current;
    if (!element) return;
    const reset = (event: Event) => {
      if (!(event.target instanceof Node) || !event.target.contains(element)) return;
      setClicks(0);
      setChecked(false);
      setCompleted(0);
      setPhases({});
      setCollected(0);
    };
    const change = (event: Event) => {
      const { object, state } = (event as CustomEvent<PlaygroundTriggerDetail>).detail;
      setPhases((previous) =>
        previous[object.id] === state.phase ? previous : { ...previous, [object.id]: state.phase },
      );
    };
    const progress = (event: Event) => {
      const { objective } = (event as CustomEvent<{ objective: { id: string; current: number } }>)
        .detail;
      if (objective.id === 'home-delivery') setCompleted(objective.current);
      if (objective.id === 'home-pickup-goal') setCollected(objective.current);
    };
    element.addEventListener('joyride:trigger:change', change);
    element.addEventListener('joyride:objective:progress', progress);
    document.addEventListener('joyride:reset', reset);
    return () => {
      element.removeEventListener('joyride:trigger:change', change);
      element.removeEventListener('joyride:objective:progress', progress);
      document.removeEventListener('joyride:reset', reset);
    };
  }, []);
  return (
    <section id="interactions" className="home-section" aria-labelledby="interactions-heading">
      <SectionHeading
        id="interactions-heading"
        number="06"
        title="Interactions & objectives"
        action={
          <div className="home-playground-actions">
            <Button variant="ghost" size="sm" onClick={props.onReset}>
              <ArrowCounterClockwiseIcon />
              Reset playground
            </Button>
            <DriveHere target={start} onDriveHere={props.onDriveHere} />
          </div>
        }
      >
        Give the drive a purpose: press buttons, make a delivery, or collect pickups. Add points and
        objectives to turn a page into a game.
      </SectionHeading>
      <div ref={floor} className="home-interaction-demo">
        <div className="home-interaction-intro" data-jr-ui="">
          <strong>Buttons & switches</strong>
          <span>Drive into either control, or click it yourself.</span>
        </div>
        <div className="home-native-controls">
          <button
            type="button"
            data-jr-id="home-button"
            data-jr-trigger="click"
            {...stateClasses}
            className="home-action-card"
            onClick={() => setClicks((value) => value + 1)}
          >
            <CursorClickIcon size={26} />
            <span className="home-action-copy">
              <strong>Drive to click</strong>
              <span>Your existing click handler.</span>
            </span>
            <span className="home-counter" aria-live="polite">
              {clicks} {clicks === 1 ? 'press' : 'presses'}
            </span>
          </button>
          <label
            data-jr-id="home-switch"
            data-jr-trigger="toggle"
            {...stateClasses}
            className="home-action-card home-checkbox-label"
          >
            <ToggleRightIcon size={26} />
            <span className="home-action-copy">
              <strong>Drive to toggle</strong>
              <span>A regular checkbox.</span>
            </span>
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              aria-label="Drive to toggle this switch"
            />
            <span className="home-switch-readout" aria-live="polite">
              {checked ? 'On' : 'Off'}
            </span>
          </label>
        </div>
        <div className="home-objective-heading" data-jr-ui="">
          <div>
            <strong>Make a delivery</strong>
            <p>Park at 1 → cross 2 → park at 3.</p>
          </div>
          <div className="home-objective-controls">
            <Tabs
              value={order}
              onValueChange={(value) => {
                setOrder(value as 'ordered' | 'any');
                setCompleted(0);
                setPhases({});
              }}
            >
              <TabsList aria-label="Step order">
                <TabsTrigger value="ordered">In order</TabsTrigger>
                <TabsTrigger value="any">Any order</TabsTrigger>
              </TabsList>
            </Tabs>
            <span className="home-objective-progress" aria-live="polite">
              <strong>{completed} / 3</strong> stops complete
            </span>
          </div>
        </div>
        <SiteTexture
          texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
          className="home-objective-floor"
        >
          <div className="home-objective-drive">
            <div ref={start} className="home-objective-ingress" aria-hidden="true">
              START →
            </div>
            <div
              data-jr-objective="home-delivery"
              data-jr-objective-order={order}
              className="home-objective"
              key={order}
            >
              {stops.map((stop, index) => {
                const phase = phases[stop.id] ?? 'idle';
                const blocked = order === 'ordered' && completed < index;
                return (
                  <div
                    key={stop.id}
                    id={stop.id}
                    className={`home-objective-stop ${stop.parking ? 'home-objective-parking' : 'home-objective-through'}`}
                    data-jr-id={stop.id}
                    data-jr-trigger={stop.parking ? 'parking' : ''}
                    data-jr-points={stop.parking ? '50' : undefined}
                    data-jr-trigger-dwell-seconds={stop.parking ? '0.6' : undefined}
                    {...stateClasses}
                  >
                    <span className="home-stop-number">0{index + 1}</span>
                    <strong>{stop.name}</strong>
                    <span className="home-stop-instruction">{stop.instruction}</span>
                    <span className="home-trigger-status" role="status">
                      {phase === 'success'
                        ? `✓ ${stop.success}`
                        : phase === 'dwelling'
                          ? 'Hold still…'
                          : phase === 'entered'
                            ? blocked
                              ? `Finish stop ${completed + 1} first`
                              : stop.parking
                                ? 'Brake to a stop'
                                : 'Keep going'
                            : 'Ready when you are'}
                    </span>
                    <span
                      className={stop.parking ? 'home-parking-symbol' : 'home-through-symbol'}
                      aria-hidden="true"
                    >
                      {stop.parking ? 'P' : '↗'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="home-trigger-legend" data-jr-ui="">
            <span>
              <i className="home-state-entered" />
              Entered
            </span>
            <span>
              <i className="home-state-dwelling" />
              Hold still
            </span>
            <span>
              <i className="home-state-success" />
              Complete
            </span>
          </div>
          <div className="home-pickup-run">
            <div className="home-pickup-copy" data-jr-ui="">
              <strong>Collect three pickups</strong>
              <span>Each pickup adds 10 points and sends a color ripple through your car.</span>
              <span className="home-pickup-progress" role="status">
                {collected} / 3 collected{collected === 3 ? ' · Complete' : ''}
              </span>
            </div>
            <div
              id="home-pickups"
              className="home-pickups"
              aria-label="Three collectible pickups"
              data-jr-objective="home-pickup-goal"
              data-jr-objective-type="collect"
              data-jr-objective-count="3"
              data-jr-objective-targets="home-pickup-1 home-pickup-2 home-pickup-3"
            >
              {[1, 2, 3].map((pickup) => (
                <span
                  key={pickup}
                  data-jr-id={`home-pickup-${pickup}`}
                  data-jr-trigger="pickup"
                  data-jr-pickup-effect-color={['#349dff', '#ad66ff', '#31d9ba'][pickup - 1]}
                  style={{
                    background: ['#a5d6ff', '#d9b8ff', '#a4ecdc'][pickup - 1],
                    borderColor: ['#349dff', '#ad66ff', '#31d9ba'][pickup - 1],
                    color: '#203b55',
                    boxShadow: 'inset 0 0 0 3px #ffffff60',
                  }}
                  data-jr-trigger-event="pickup-collected"
                  data-jr-points="10"
                  className="home-pickup"
                  aria-label={`Collectible pickup ${pickup}`}
                >
                  ✦
                </span>
              ))}
            </div>
          </div>
        </SiteTexture>
      </div>
      <p className="home-objective-options" data-jr-ui="">
        Objectives can also count crushed, broken, or ignited targets, or challenge visitors to
        reach a score.
      </p>
      <CodeDisclosure label="Build an interaction or objective">
        <div className="home-code-pair" data-jr-ui="">
          <CodeBlock
            title="events.html"
            language="html"
            compact
            wrap
            maxHeight={480}
            code={
              '<button\n  data-jr-trigger="click"\n>\n  Press me\n</button>\n<input\n  type="checkbox"\n  data-jr-trigger="toggle"\n/>\n\n<div\n  id="parking"\n  data-jr-trigger="parking"\n  data-jr-points="50"\n  data-jr-trigger-dwell-seconds="0.6"\n  data-jr-trigger-success-class="is-success"\n>\n  Park here\n</div>\n\n<div id="pickups">\n  <span\n    data-jr-trigger="pickup"\n    data-jr-pickup-effect-color="#349dff"\n    data-jr-trigger-event="pickup-collected"\n    data-jr-points="10"\n  >\n    ✦\n  </span>\n  <span\n    data-jr-trigger="pickup"\n    data-jr-pickup-effect-color="#ad66ff"\n    data-jr-trigger-event="pickup-collected"\n    data-jr-points="10"\n  >\n    ✦\n  </span>\n  <span\n    data-jr-trigger="pickup"\n    data-jr-pickup-effect-color="#31d9ba"\n    data-jr-trigger-event="pickup-collected"\n    data-jr-points="10"\n  >\n    ✦\n  </span>\n</div>\n<output\n  id="score"\n  data-jr-hud="points"\n>\n  0\n</output>'
            }
          />
          <CodeBlock
            title="events.js"
            language="javascript"
            compact
            wrap
            maxHeight={480}
            code={`ride.objective('supplies', {
  type: 'collect', count: 3,
});
ride.on('objective:complete', ({ objective }) => {
  console.log('Complete:', objective.id);
});

ride.objective('high-score', { type: 'score', points: 30 });

document.querySelector('#parking').addEventListener(
  'joyride:trigger:stop', ({ detail }) => {
    console.log('Parked:', detail.vehicle.id);
  },
);

// Points update the shared score HUD automatically.
// Events bubble: one listener handles every pickup.
document.querySelector('#pickups').addEventListener(
  'joyride:pickup-collected', ({ detail }) => {
    console.log('Collected:', detail.object.id);
  },
);`}
          />
        </div>
      </CodeDisclosure>
    </section>
  );
}
