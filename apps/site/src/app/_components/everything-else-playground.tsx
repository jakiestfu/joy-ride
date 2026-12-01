import { useRef, useState } from 'react';
import { XIcon } from '@phosphor-icons/react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@joy-ride/ui/controls';
import { SiteTexture } from '@joy-ride/ui/controls';
import {
  sectionClassName,
  CodeDisclosure,
  DriveHere,
  Key,
  SectionHeading,
  type HomeContentProps,
} from './shared';

const readouts = [
  { field: 'speed', label: 'mph', initial: '0' },
  { field: 'gear', label: 'gear', initial: 'N' },
  { field: 'rpm', label: 'rpm', initial: '0' },
  { field: 'health', label: 'health', initial: '0' },
  { field: 'points', label: 'points', initial: '0' },
  { field: 'fps', label: 'fps', initial: '0' },
] as const;

export function EverythingElsePlayground({ props }: { props: HomeContentProps }) {
  const [showExampleHud, setShowExampleHud] = useState(false);
  const lightingEntry = useRef<HTMLDivElement>(null);
  const contrast = props.theme === 'light' ? 'dark' : 'light';
  return (
    <section id="features" className={sectionClassName} aria-labelledby="features-heading">
      <SectionHeading id="features-heading" number="09" title="Everything else">
        The little touches: an engine that responds, a horn, slow motion, lights, and a dashboard of
        your own.
      </SectionHeading>
      <div className="grid grid-cols-2 items-start [gap:12px_48px] max-[760px]:grid-cols-[minmax(0,_1fr)] max-[760px]:gap-0">
        <article
          id="example-engine-audio"
          className="min-w-0 pt-6 pb-3 border-t border-border [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] [&>.home-detail-note]:mt-[18px] [&>.home-detail-note]:text-[11px]"
          aria-labelledby="example-engine-audio-heading"
        >
          <h3
            id="example-engine-audio-heading"
            className="[margin:0_0_12px] text-lg font-[550] tracking-[-0.025em]"
          >
            Engine sound & horns
          </h3>
          <p className="max-w-[56ch] [margin:0_0_18px] text-muted-foreground text-[13px] leading-[1.75]">
            Hear the engine rev and the tires squeal. Each car has its own sound and horn.
          </p>
          <div
            className="flex items-center flex-wrap gap-3 min-h-7 text-muted-foreground text-xs leading-[1.75]"
            data-jr-ui=""
          >
            <Button variant="secondary" size="sm" onClick={props.onMute}>
              {props.muted ? 'Enable sound' : 'Mute sound'}
            </Button>
            <span>
              Hold <Key>H</Key> to honk
            </span>
          </div>
          <div
            className="flex gap-5 mt-[18px] text-muted-foreground font-mono text-[11px] tabular-nums"
            data-jr-ui=""
          >
            <span>
              <output data-jr-hud="rpm" className="text-foreground">
                0
              </output>{' '}
              rpm
            </span>
            <span>
              Gear{' '}
              <output data-jr-hud="gear" className="text-foreground">
                N
              </output>
            </span>
          </div>
          <CodeDisclosure label="Customize the horn">
            <CodeBlock
              title="sound.js"
              language="javascript"
              compact
              wrap
              code={
                "const kit = JoyRide.define({\n  vehicles: {\n    'my-car': {\n      base: 'porsche-911-997',\n      sound: {\n        horn: { lowHz: 380, highHz: 480, tone: 'trumpet', level: 0.6 },\n      },\n    },\n  },\n});\n\nconst ride = JoyRide.mount({ definitions: kit, player: { vehicle: 'my-car' } });\n// Start sound from a click or another user gesture.\nawait ride.startAudio();"
              }
            />
          </CodeDisclosure>
        </article>
        <article
          id="example-engine-slow-mo"
          className="min-w-0 pt-6 pb-3 border-t border-border [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] [&>.home-detail-note]:mt-[18px] [&>.home-detail-note]:text-[11px]"
          aria-labelledby="example-engine-slow-mo-heading"
        >
          <h3
            id="example-engine-slow-mo-heading"
            className="[margin:0_0_12px] text-lg font-[550] tracking-[-0.025em]"
          >
            Slow motion
          </h3>
          <p className="max-w-[56ch] [margin:0_0_18px] text-muted-foreground text-[13px] leading-[1.75]">
            Take in the chaos at half speed. The action and audio slow down together.
          </p>
          <div
            className="flex items-center flex-wrap gap-3 min-h-7 text-muted-foreground text-xs leading-[1.75]"
            data-jr-ui=""
          >
            <Key>V</Key>
            <span>Hold to slow down. Release to return to normal speed.</span>
          </div>
          <CodeDisclosure label="Control slow motion">
            <CodeBlock
              title="slow-motion.js"
              language="javascript"
              compact
              wrap
              code={
                'await ride.setSlowMo(true, {\n  speedFactor: 0.5,\n  rampMs: 300,\n  zoomFactor: 0,\n});\n\nawait ride.setSlowMo(false);'
              }
            />
          </CodeDisclosure>
        </article>
        <article
          id="auto-contrast"
          className="min-w-0 pt-6 pb-3 border-t border-border [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] [&>.home-detail-note]:mt-[18px] [&>.home-detail-note]:text-[11px]"
          aria-labelledby="auto-contrast-heading"
        >
          <h3
            id="auto-contrast-heading"
            className="[margin:0_0_12px] text-lg font-[550] tracking-[-0.025em]"
          >
            Lighting & contrast
          </h3>
          <p className="max-w-[56ch] [margin:0_0_18px] text-muted-foreground text-[13px] leading-[1.75]">
            Lights, tire marks, and vehicle details adapt to the ground beneath the car.
          </p>
          <div
            className="flex items-center flex-wrap gap-3 min-h-7 text-muted-foreground text-xs leading-[1.75]"
            data-jr-ui=""
          >
            <DriveHere target={lightingEntry} onDriveHere={props.onDriveHere} />
            <span>
              <Key>U</Key> toggles underglow
            </span>
          </div>
          <SiteTexture
            texture={contrast === 'dark' ? 'asphalt' : 'grid'}
            tone={contrast}
            data-demo-tone={contrast}
            className="relative min-h-40 mt-[18px] border border-border rounded-[10px]"
          >
            <div
              ref={lightingEntry}
              className="absolute left-[50%] top-[50%] w-[1px] h-[1px]"
              aria-hidden="true"
            />
          </SiteTexture>
          <CodeDisclosure label="Configure the lighting">
            <CodeBlock
              title="lighting.js"
              language="javascript"
              compact
              wrap
              code={
                "ride.updateSettings({game:{headlights: true,underglow: '#66e6ff',underglowOpacity: 0.6}});"
              }
            />
          </CodeDisclosure>
        </article>
        <article
          id="example-readouts"
          className="min-w-0 pt-6 pb-3 border-t border-border [scroll-margin-top:calc(var(--site-nav-height)_+_var(--home-section-nav-height)_+_20px_-_90px)] [&>p]:max-w-[56ch] [&>p]:[margin:0_0_18px] [&>p]:text-muted-foreground [&>p]:text-[13px] [&>p]:leading-[1.75] [&>.home-detail-note]:mt-[18px] [&>.home-detail-note]:text-[11px]"
          aria-labelledby="example-readouts-heading"
        >
          <h3
            id="example-readouts-heading"
            className="[margin:0_0_12px] text-lg font-[550] tracking-[-0.025em]"
          >
            Live readouts
          </h3>
          <p>Put speed, gear, points, and other live values into your own HTML.</p>
          <Button variant="outline" size="sm" onClick={() => setShowExampleHud(true)}>
            Show sample dashboard
          </Button>
          <p className="home-detail-note">
            Use <code>data-jr-hud-unit="kmh"</code> for kilometres per hour, or
            <code> data-jr-hud-precision="1"</code> for a decimal place.
          </p>
          <CodeDisclosure label="Add live readouts">
            <CodeBlock
              title="readouts.html"
              language="html"
              compact
              wrap
              code={
                '<output\n  data-jr-hud="speed"\n>\n  0\n</output> mph\n<output\n  data-jr-hud="gear"\n>\n  N\n</output> gear\n<output\n  data-jr-hud="rpm"\n>\n  0\n</output> rpm\n<output\n  data-jr-hud="health"\n>\n  0\n</output> health\n<output\n  data-jr-hud="points"\n>\n  0\n</output> points\n<output\n  data-jr-hud="fps"\n>\n  0\n</output> fps'
              }
            />
          </CodeDisclosure>
        </article>
      </div>
      {showExampleHud && (
        <Card
          role="region"
          aria-label="Sample driving dashboard"
          data-jr-ui=""
          className="fixed right-4 bottom-4 z-30 w-64 gap-3 border-border bg-background py-3 shadow-lg"
        >
          <CardHeader className="flex items-center justify-between gap-2 px-4">
            <CardTitle className="text-sm">Driving dashboard</CardTitle>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Close sample dashboard"
              onClick={() => setShowExampleHud(false)}
            >
              <XIcon />
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-3 px-4">
            {readouts.map(({ field, label, initial }) => (
              <div key={field} className="min-w-0">
                <output data-jr-hud={field} className="block font-mono text-lg tabular-nums">
                  {initial}
                </output>
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  {label}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
