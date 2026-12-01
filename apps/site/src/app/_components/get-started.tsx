import { CodeBlock } from '@joy-ride/ui/code-block';
import {
  Button,
  buttonVariants,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@joy-ride/ui/controls';
import { ArrowUpRightIcon, GithubLogoIcon } from '@phosphor-icons/react';
import { sectionClassName, SectionHeading, type HomeContentProps } from './shared';

const examples = {
  html: '<h1\n  data-jr-breakable\n  data-jr-burnable\n>\n  Page title\n</h1>\n\n<script\n  type="module"\n  src="https://unpkg.com/@joy-ride/joy-ride@latest/embed.js"\n  data-jr-mount\n></script>',
  javascript: `import JoyRide from '@joy-ride/joy-ride';\n\nconst ride = JoyRide.mount({\n  player: { vehicle: 'porsche-911-997' },\n});\nawait ride.ready;\n\nride.bind('.headline', {\n  breakable: true,\n  burnable: { burnSeconds: 15 },\n});`,
};

export function GetStarted({ props }: { props: HomeContentProps }) {
  return (
    <section id="build" className={sectionClassName} aria-labelledby="build-heading">
      <SectionHeading id="build-heading" number="01" title="Get started">
        One script turns your existing HTML into a playground. No new layout required.
      </SectionHeading>
      <div
        className="grid grid-cols-[minmax(0,_1.15fr)_minmax(0,_0.85fr)] [gap:clamp(28px,_5vw,_64px)] items-start max-[760px]:grid-cols-[minmax(0,_1fr)] max-[760px]:gap-[26px]"
        data-jr-ui=""
      >
        <Tabs defaultValue="html" className="min-w-0">
          <TabsList aria-label="Setup method" className="mb-3">
            <TabsTrigger value="html">Script tag</TabsTrigger>
            <TabsTrigger value="javascript">JavaScript</TabsTrigger>
          </TabsList>
          {(['html', 'javascript'] as const).map((language) => (
            <TabsContent key={language} value={language}>
              <CodeBlock
                code={examples[language]}
                language={language}
                title={language === 'html' ? 'index.html' : 'playground.js'}
                compact
                wrap
              />
            </TabsContent>
          ))}
        </Tabs>
        <div className="pt-2">
          <ol className="list-none [counter-reset:setup] p-0 [margin:0_0_28px] grid gap-6 [&_li::before]:[content:'0'_counter(setup)] [&_li::before]:absolute [&_li::before]:left-0 [&_li::before]:top-[3px] [&_li::before]:font-mono [&_li::before]:text-[10px] [&_li::before]:text-primary max-[760px]:gap-[18px]">
            <li className="relative pl-9 [counter-increment:setup]">
              <strong className="text-sm font-semibold">Add Joy Ride</strong>
              <p className="m-0 mt-1.5 max-w-[34ch] text-[13px] leading-[1.65] text-muted-foreground max-[760px]:max-w-[none]">
                Paste the script into your page, or mount it from JavaScript.
              </p>
            </li>
            <li className="relative pl-9 [counter-increment:setup]">
              <strong className="text-sm font-semibold">Choose what reacts</strong>
              <p className="m-0 mt-1.5 max-w-[34ch] text-[13px] leading-[1.65] text-muted-foreground max-[760px]:max-w-[none]">
                Make a heading breakable or an image burnable with a data attribute or{' '}
                <code className="text-xs text-foreground">ride.bind()</code>.
              </p>
            </li>
            <li className="relative pl-9 [counter-increment:setup]">
              <strong className="text-sm font-semibold">Take it for a drive</strong>
              <p className="m-0 mt-1.5 max-w-[34ch] text-[13px] leading-[1.65] text-muted-foreground max-[760px]:max-w-[none]">
                Use WASD or the arrow keys to drive. Click the car to choose a vehicle and tools.
              </p>
            </li>
          </ol>
          <div className="flex flex-wrap items-center gap-[10px]">
            <Button onClick={props.onEmbed}>
              Add to your site <ArrowUpRightIcon />
            </Button>
            <a
              href="https://github.com/jakiestfu/joy-ride"
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              <GithubLogoIcon /> Source
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
