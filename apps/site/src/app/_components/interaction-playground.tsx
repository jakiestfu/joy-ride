import { SiteTexture } from '@joy-ride/ui/controls';
import { useEffect, useRef, useState } from 'react';
import { ArrowCounterClockwiseIcon, CursorClickIcon, ToggleRightIcon } from '@phosphor-icons/react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button, Tabs, TabsList, TabsTrigger } from '@joy-ride/ui/controls';
import type { TriggerPhase, PlaygroundTriggerDetail } from '@joy-ride/engine/playground';
import {
  sectionClassName,
  CodeDisclosure,
  SectionHeading,
  DriveHere,
  type HomeContentProps,
} from './shared';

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
    <section id="interactions" className={sectionClassName} aria-labelledby="interactions-heading">
      <SectionHeading
        id="interactions-heading"
        number="06"
        title="Interactions & objectives"
        action={
          <div className="flex gap-2 flex-wrap items-center max-[760px]:ml-6">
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
      <div
        ref={floor}
        className="[--arrival-entered:#5889e8] [--arrival-dwelling:#d6a139] [--arrival-success:#53ad7c] [&_.home-objective-stop]:relative [&_.home-objective-stop]:min-h-52 [&_.home-objective-stop]:p-[22px] [&_.home-objective-stop]:flex [&_.home-objective-stop]:flex-col [&_.home-objective-stop]:items-start [&_.home-objective-stop]:[border:2px_dashed_color-mix(in_srgb,_var(--foreground)_28%,_transparent)] [&_.home-objective-stop]:rounded-[8px] [&_.home-objective-stop]:[background:color-mix(in_srgb,_var(--background)_70%,_transparent)] [&_.home-objective-stop]:text-foreground [&_.is-entered]:[--arrival-color:var(--arrival-entered)] [&_.is-dwelling]:[--arrival-color:var(--arrival-dwelling)] [&_.is-success]:[--arrival-color:var(--arrival-success)] [&_:is(.home-action-card,_.home-objective-stop):is(.is-entered,_.is-dwelling,_.is-success)]:border-[var(--arrival-color)] [&_:is(.home-action-card,_.home-objective-stop):is(.is-entered,_.is-dwelling,_.is-success)]:[background:color-mix(in_srgb,_var(--arrival-color)_15%,_var(--background))] [&_:is(.home-action-card,_.home-objective-stop):is(.is-entered,_.is-dwelling,_.is-success)]:shadow-[inset_0_0_0_1px_color-mix(in_srgb,_var(--arrival-color)_20%,_transparent)] [&_:is(.home-action-card,_.home-objective-stop):is(.is-entered,_.is-dwelling,_.is-success)]:text-foreground"
      >
        <div className="flex flex-col gap-[6px] text-sm text-muted-foreground" data-jr-ui="">
          <strong className="text-foreground text-base font-[550]">Buttons & switches</strong>
          <span>Drive into either control, or click it yourself.</span>
        </div>
        <div className="grid grid-cols-2 gap-5 mt-5 max-[760px]:grid-cols-1 max-[760px]:gap-[14px]">
          <button
            type="button"
            data-jr-id="home-button"
            data-jr-trigger="click"
            {...stateClasses}
            className="home-action-card flex items-center gap-[18px] min-h-29 p-6 border border-border rounded-[10px] [background:color-mix(in_srgb,_var(--foreground)_3%,_var(--background))] text-foreground text-left cursor-pointer focus-visible:[outline:2px_solid_var(--foreground)] focus-visible:[outline-offset:4px] [&>svg]:shrink-0 motion-safe:[transition:border-color_150ms,_background-color_150ms,_box-shadow_150ms] max-[760px]:py-5 max-[760px]:px-4 max-[760px]:gap-3"
            onClick={() => setClicks((value) => value + 1)}
          >
            <CursorClickIcon size={26} />
            <span className="grid gap-[7px] [flex:1]">
              <strong className="text-base font-[550] max-[760px]:text-[15px]">
                Drive to click
              </strong>
              <span className="text-[13px] text-muted-foreground">
                Your existing click handler.
              </span>
            </span>
            <span
              className="shrink-0 font-mono text-xs py-[6px] px-2 rounded-[5px] [background:color-mix(in_srgb,_var(--foreground)_8%,_transparent)]"
              aria-live="polite"
            >
              {clicks} {clicks === 1 ? 'press' : 'presses'}
            </span>
          </button>
          <label
            data-jr-id="home-switch"
            data-jr-trigger="toggle"
            {...stateClasses}
            className="home-action-card flex items-center gap-[18px] min-h-29 p-6 border border-border rounded-[10px] [background:color-mix(in_srgb,_var(--foreground)_3%,_var(--background))] text-foreground text-left cursor-pointer focus-visible:[outline:2px_solid_var(--foreground)] focus-visible:[outline-offset:4px] [&>svg]:shrink-0 motion-safe:[transition:border-color_150ms,_background-color_150ms,_box-shadow_150ms] max-[760px]:py-5 max-[760px]:px-4 max-[760px]:gap-3"
          >
            <ToggleRightIcon size={26} />
            <span className="grid gap-[7px] [flex:1]">
              <strong className="text-base font-[550] max-[760px]:text-[15px]">
                Drive to toggle
              </strong>
              <span className="text-[13px] text-muted-foreground">A regular checkbox.</span>
            </span>
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              aria-label="Drive to toggle this switch"
              className="[accent-color:var(--foreground)] w-6 h-6"
            />
            <span
              className="shrink-0 font-mono text-xs py-[6px] px-2 rounded-[5px] [background:color-mix(in_srgb,_var(--foreground)_8%,_transparent)]"
              aria-live="polite"
            >
              {checked ? 'On' : 'Off'}
            </span>
          </label>
        </div>
        <div
          className="flex flex-wrap gap-5 items-center justify-between [margin-block:38px_20px]"
          data-jr-ui=""
        >
          <div>
            <strong className="text-foreground text-base font-[550]">Make a delivery</strong>
            <p className="text-sm text-muted-foreground [margin:7px_0_0]">
              Park at 1 → cross 2 → park at 3.
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-5 max-[760px]:gap-[14px]">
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
            <span className="text-muted-foreground text-xs" aria-live="polite">
              <strong className="text-foreground text-base font-[550] font-mono text-[13px]">
                {completed} / 3
              </strong>{' '}
              stops complete
            </span>
          </div>
        </div>
        <SiteTexture
          texture={props.theme === 'dark' ? 'asphalt' : 'grid'}
          className="rounded-[12px] border border-border [padding:22px_26px_26px] max-[760px]:[padding:12px_16px_22px]"
        >
          <div className="grid grid-cols-[72px_minmax(0,_1fr)] gap-[14px] max-[760px]:grid-cols-1 max-[760px]:gap-2">
            <div
              ref={start}
              className="min-h-16 flex items-center text-muted-foreground font-mono text-[11px] tracking-[0.15em]"
              aria-hidden="true"
            >
              START →
            </div>
            <div
              data-jr-objective="home-delivery"
              data-jr-objective-order={order}
              className="grid grid-cols-3 gap-8 max-[760px]:grid-cols-1 max-[760px]:gap-[22px]"
              key={order}
            >
              {stops.map((stop, index) => {
                const phase = phases[stop.id] ?? 'idle';
                const blocked = order === 'ordered' && completed < index;
                return (
                  <div
                    key={stop.id}
                    id={stop.id}
                    className={`home-objective-stop [&.home-objective-through]:[border-style:solid] [&_strong]:text-lg [&_strong]:font-[550] [&_strong]:mt-4 motion-safe:[transition:border-color_150ms,_background-color_150ms,_box-shadow_150ms] max-[760px]:min-h-[190px] max-[760px]:p-[22px]  ${stop.parking ? '' : 'home-objective-through'}  `}
                    data-jr-id={stop.id}
                    data-jr-trigger={stop.parking ? 'parking' : ''}
                    data-jr-points={stop.parking ? '50' : undefined}
                    data-jr-trigger-dwell-seconds={stop.parking ? '0.6' : undefined}
                    {...stateClasses}
                  >
                    <span className="text-muted-foreground font-mono text-[11px]">
                      0{index + 1}
                    </span>
                    <strong>{stop.name}</strong>
                    <span className="text-muted-foreground text-[13px] mt-[6px]">
                      {stop.instruction}
                    </span>
                    <span
                      className="text-xs font-[550] mt-6 max-w-[calc(100%_-_24px)] relative z-1 before:[content:''] before:[display:inline-block] before:w-[6px] before:h-[6px] before:rounded-full before:mr-[7px] before:[background:var(--arrival-color,_var(--muted-foreground))] before:[vertical-align:middle]"
                      role="status"
                    >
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
                      className={
                        stop.parking
                          ? 'absolute right-4 bottom-2 text-[color-mix(in_srgb,_var(--foreground)_16%,_transparent)] text-[48px] font-[650]'
                          : 'absolute right-4 bottom-2 text-[color-mix(in_srgb,_var(--foreground)_16%,_transparent)] text-[48px] font-[650]'
                      }
                      aria-hidden="true"
                    >
                      {stop.parking ? 'P' : '↗'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div
            className="flex flex-wrap justify-center gap-6 mt-[22px] text-xs text-muted-foreground [&_i]:w-2 [&_i]:h-2 [&_i]:rounded-full"
            data-jr-ui=""
          >
            <span className="inline-flex items-center gap-[7px]">
              <i className="bg-[var(--arrival-entered)]" />
              Entered
            </span>
            <span className="inline-flex items-center gap-[7px]">
              <i className="bg-[var(--arrival-dwelling)]" />
              Hold still
            </span>
            <span className="inline-flex items-center gap-[7px]">
              <i className="bg-[var(--arrival-success)]" />
              Complete
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-6 border-t border-border mt-[26px] [padding:26px_0_6px] max-[760px]:justify-center">
            <div
              className="flex flex-col gap-[6px] text-sm text-muted-foreground max-[760px]:w-full"
              data-jr-ui=""
            >
              <strong className="text-foreground text-base font-[550]">
                Collect three pickups
              </strong>
              <span>Each pickup adds 10 points and sends a color ripple through your car.</span>
              <span className="font-mono text-xs text-foreground mt-[5px]" role="status">
                {collected} / 3 collected{collected === 3 ? ' · Complete' : ''}
              </span>
            </div>
            <div
              id="home-pickups"
              className="flex items-center justify-center gap-12 px-3 min-h-15 max-[760px]:gap-[42px] max-[760px]:w-full"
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
                  className="inline-flex justify-center items-center w-11 h-11 [border:2px_solid_#bd8e36] text-[#72521f] bg-[#f0c86c] rounded-full text-2xl shadow-[inset_0_0_0_3px_#f5d68e]"
                  aria-label={`Collectible pickup ${pickup}`}
                >
                  ✦
                </span>
              ))}
            </div>
          </div>
        </SiteTexture>
      </div>
      <p
        className="max-w-165 [margin:24px_0_0] text-muted-foreground text-[13px] leading-[1.75]"
        data-jr-ui=""
      >
        Objectives can also count crushed, broken, or ignited targets, or challenge visitors to
        reach a score.
      </p>
      <CodeDisclosure label="Build an interaction or objective">
        <div
          className="home-code-pair grid grid-cols-2 gap-4 mt-6 max-[700px]:grid-cols-1"
          data-jr-ui=""
        >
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
