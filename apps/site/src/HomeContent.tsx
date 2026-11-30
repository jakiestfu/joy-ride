import { createPortal } from 'react-dom';
import { JoyRideLogo } from '@joy-ride/ui';
import { Button, Kbd, buttonVariants } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon, CheckIcon, CopyIcon, GithubLogoIcon } from '@phosphor-icons/react';
import { SiteNavbar } from './components/SiteNavbar';
import { GetStarted } from './home/GetStarted';
import { InteractionPlayground } from './home/InteractionPlayground';
import { ObjectPlayground } from './home/ObjectPlayground';
import { FirePlayground } from './home/FirePlayground';
import { EnginePlayground } from './home/EnginePlayground';
import { ToolPlayground } from './home/ToolPlayground';
import { LiquidPlayground } from './home/LiquidPlayground';
import { DebrisPlayground } from './home/DebrisPlayground';
import { EverythingElsePlayground } from './home/EverythingElsePlayground';
import { HandwrittenNote } from './home/HandwrittenNote';
import { Key, type HomeContentProps as Props } from './home/shared';
import { useEffect, useRef, useState } from 'react';

const base = import.meta.env.BASE_URL;
const github = 'https://github.com/jakiestfu/joy-ride';
const sectionLinks = [
  { id: 'build', label: '01 Get started' },
  { id: 'objects', label: '02 Objects' },
  { id: 'tools', label: '03 Tools' },
  { id: 'fire', label: '04 Fire' },
  { id: 'liquids', label: '05 Liquids' },
  { id: 'interactions', label: '06 Interactions' },
  { id: 'engine', label: '07 Driving' },
  { id: 'debris', label: '08 Debris' },
  { id: 'features', label: '09 Everything else' },
] as const;

function PlaygroundSectionNav() {
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const rail = navRef.current?.querySelector('.home-playground-index-inner');
    const link = rail?.querySelector('[aria-current="location"]');
    if (!rail || !link) return;
    const bounds = rail.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    if (item.left < bounds.left) rail.scrollLeft += item.left - bounds.left - 12;
    else if (item.right > bounds.right) rail.scrollLeft += item.right - bounds.right + 12;
  }, [activeSection]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const edge = (navRef.current?.getBoundingClientRect().bottom ?? 0) + 72;
      let active: string | null = null;
      for (const { id } of sectionLinks) {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= edge) active = id;
        else break;
      }
      setActiveSection((current) => (current === active ? current : active));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <nav
      ref={navRef}
      className="home-playground-index"
      aria-label="Playground sections"
      data-jr-ui=""
    >
      <div className="home-playground-index-inner">
        {sectionLinks.map(({ id, label }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={activeSection === id ? 'location' : undefined}
            onClick={() => setActiveSection(id)}
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

function VehicleIntro({ props }: { props: Props }) {
  return (
    <section
      id="playground"
      ref={props.surfaceRef}
      tabIndex={-1}
      className="home-car-intro outline-none"
      aria-label="Use WASD or arrow keys to drive. Click the car to customize it."
    >
      <div
        ref={props.spawnRef}
        className="home-arrival-target"
        data-jr-entry=""
        data-jr-entry-angle-rad="-0.12"
        data-jr-entry-distance-px="380"
        data-jr-entry-speed-mps="31"
        data-jr-entry-fade-fraction="0.5"
        data-jr-entry-steer="-0.16"
      />
    </section>
  );
}

export function HomeContent(props: Props) {
  const [agentCopyStatus, setAgentCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyAgentGuide = async () => {
    try {
      const response = await fetch(`${base}llms.txt`);
      if (!response.ok) throw new Error(`Could not load agent guide (${response.status})`);
      await navigator.clipboard.writeText(await response.text());
      setAgentCopyStatus('copied');
    } catch {
      setAgentCopyStatus('error');
    }
  };
  return (
    <>
      <SiteNavbar page="home" theme={props.theme} onTheme={props.onTheme} onEmbed={props.onEmbed} />
      <main className="home-main">
        <div className="home-opening">
          <section className="home-hero" aria-labelledby="home-title">
            <div className="home-hero-logo">
              <JoyRideLogo
                animateOnEnter
                style={{ color: 'var(--foreground)' }}
                data-jr-burnable=""
                data-jr-burnable-burn-seconds="12"
                className="home-playable-logo block h-full w-full"
              />
              <HandwrittenNote className="home-hero-logo-note">
                Yes, even the logo. Hold <Key>3</Key>.
              </HandwrittenNote>
            </div>
            <div className="home-hero-headline">
              <h1 id="home-title" data-jr-breakable="" data-jr-burnable="">
                The page less traveled.
              </h1>
              <HandwrittenNote className="home-hero-title-note">
                This headline is fair game. Try <Key>2</Key>.
              </HandwrittenNote>
            </div>
            <div className="home-hero-copy">
              <p data-jr-pushable="">
                A browser toy for vehicular misconduct. Add one script and turn your page into a
                destructible playground.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <a href="#objects" className={buttonVariants()} data-jr-liquid="paint">
                  What’s possible <ArrowUpRightIcon />
                </a>
                <Button variant="secondary" onClick={copyAgentGuide}>
                  {agentCopyStatus === 'copied' ? <CheckIcon /> : <CopyIcon />}
                  {agentCopyStatus === 'copied' ? 'Copied for your agent' : 'Copy for AI agents'}
                </Button>
              </div>
              <span className="sr-only" role="status">
                {agentCopyStatus === 'error'
                  ? 'Could not copy the guide. Open the llms.txt link instead.'
                  : agentCopyStatus === 'copied'
                    ? 'Agent guide copied to clipboard.'
                    : ''}
              </span>
              {agentCopyStatus === 'error' && (
                <a className="home-agent-guide-link" href={`${base}llms.txt`}>
                  Open the agent guide <ArrowUpRightIcon />
                </a>
              )}
            </div>
          </section>
          <VehicleIntro props={props} />
        </div>
        <PlaygroundSectionNav />
        <GetStarted props={props} />
        <ObjectPlayground props={props} />
        <ToolPlayground props={props} />
        <FirePlayground props={props} />
        <LiquidPlayground props={props} />
        <InteractionPlayground key={props.resetKey} props={props} />
        <EnginePlayground props={props} />
        <DebrisPlayground props={props} />
        <EverythingElsePlayground props={props} />
        <section className="home-outro" aria-labelledby="home-outro-heading" data-jr-ui="">
          <p className="home-eyebrow">Your page is next</p>
          <h2 id="home-outro-heading">Make your page the playground.</h2>
          <p>Add the script, choose what reacts, and give visitors something to play with.</p>
          <div className="home-setup-actions">
            <Button onClick={props.onEmbed}>
              Add to your site <ArrowUpRightIcon />
            </Button>
            <a href={`${base}docs/`} className={buttonVariants({ variant: 'secondary' })}>
              Explore the docs <ArrowUpRightIcon />
            </a>
          </div>
        </section>
      </main>
      {props.driveEnabled &&
        !props.showHint &&
        typeof document !== 'undefined' &&
        createPortal(
          <Button
            type="button"
            variant="ghost"
            className="home-clear-hint"
            data-jr-ui=""
            data-jr-foreground=""
            onClick={props.onClear}
            aria-label="Clear screen (C)"
            title="Clear effects and restore the playground without moving your car"
          >
            <span>
              <span className="home-clear-keyhint">
                <Kbd>C</Kbd> to{' '}
              </span>
              clear screen
            </span>
          </Button>,
          document.body,
        )}
      <footer className="home-footer" data-jr-ui="">
        <a href="#top" className="home-brand" aria-label="Joy Ride home">
          <JoyRideLogo className="h-full w-full" />
        </a>
        <span>Open source browser toy</span>
        <div className="flex flex-wrap gap-1">
          <a href={`${base}docs/`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            API reference <ArrowUpRightIcon />
          </a>
          <a
            href={`${github}/releases/latest`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            Desktop & extension <ArrowUpRightIcon />
          </a>
          <a
            href={github}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            <GithubLogoIcon /> GitHub
          </a>
        </div>
      </footer>
    </>
  );
}
