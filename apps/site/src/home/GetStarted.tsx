import { CodeBlock } from '@joy-ride/ui';
import {
  Button,
  buttonVariants,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@joy-ride/ui/controls';
import { ArrowUpRightIcon, GithubLogoIcon } from '@phosphor-icons/react';
import { SectionHeading, type HomeContentProps } from './shared';

const examples = {
  html: '<h1\n  data-jr-breakable\n  data-jr-burnable\n>\n  Page title\n</h1>\n\n<script\n  type="module"\n  src="https://unpkg.com/@joy-ride/joy-ride@latest/embed.js"\n  data-jr-mount\n></script>',
  javascript: `import JoyRide from '@joy-ride/joy-ride';\n\nconst ride = JoyRide.mount({\n  player: { vehicle: 'porsche-911-997' },\n});\nawait ride.ready;\n\nride.bind('.headline', {\n  breakable: true,\n  burnable: { burnSeconds: 15 },\n});`,
};

export function GetStarted({ props }: { props: HomeContentProps }) {
  return (
    <section id="build" className="home-section home-build" aria-labelledby="build-heading">
      <SectionHeading id="build-heading" number="01" title="Get started">
        One script turns your existing HTML into a playground. No new layout required.
      </SectionHeading>
      <div className="home-build-layout" data-jr-ui="">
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
        <div className="home-build-copy">
          <ol className="home-setup-steps">
            <li>
              <strong>Add Joy Ride</strong>
              <p>Paste the script into your page, or mount it from JavaScript.</p>
            </li>
            <li>
              <strong>Choose what reacts</strong>
              <p>
                Make a heading breakable or an image burnable with a data attribute or{' '}
                <code>ride.bind()</code>.
              </p>
            </li>
            <li>
              <strong>Take it for a drive</strong>
              <p>
                Use WASD or the arrow keys to drive. Click the car to choose a vehicle and tools.
              </p>
            </li>
          </ol>
          <div className="home-setup-actions">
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
