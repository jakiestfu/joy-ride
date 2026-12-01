import { createPortal } from 'react-dom';
import { JoyRideLogo } from '@joy-ride/ui/brand';
import { Button, Kbd, buttonVariants } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon, CheckIcon, CopyIcon, GithubLogoIcon } from '@phosphor-icons/react';
import { SiteNavbar } from '../../components/site-navbar';
import { GetStarted } from './get-started';
import { InteractionPlayground } from './interaction-playground';
import { ObjectPlayground } from './object-playground';
import { FirePlayground } from './fire-playground';
import { EnginePlayground } from './engine-playground';
import { ToolPlayground } from './tool-playground';
import { LiquidPlayground } from './liquid-playground';
import { DebrisPlayground } from './debris-playground';
import { EverythingElsePlayground } from './everything-else-playground';
import { HandwrittenNote } from './handwritten-note';
import { Key, type HomeContentProps as Props } from './shared';
import { useEffect, useRef, useState } from 'react';

import { siteBase as base } from '../../lib/site';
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
      className="w-[100vw] [margin-inline:calc(50%_-_50vw)] min-h-[var(--home-section-nav-height)] sticky top-[var(--site-nav-height)] z-2 [border-block:1px_solid_var(--border)] bg-background text-muted-foreground [&_a[aria-current=location]]:text-foreground [&_a[aria-current=location]]:underline [&_a[aria-current=location]]:[text-underline-offset:4px] [&_a:hover]:text-foreground [&_a:hover]:underline [&_a:hover]:[text-underline-offset:4px]"
      aria-label="Playground sections"
      data-jr-ui=""
    >
      <div className="home-playground-index-inner w-[min(100%_-_64px,_1120px)] mx-auto flex items-center gap-[26px] overflow-x-auto [scrollbar-width:none] py-[15px] px-0 [font:11px/16px_var(--font-mono,_monospace)] whitespace-nowrap [&::-webkit-scrollbar]:hidden max-[760px]:w-[min(100%_-_36px,_560px)]">
        {sectionLinks.map(({ id, label }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={activeSection === id ? 'location' : undefined}
            onClick={() => setActiveSection(id)}
            className="[flex:none]"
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
      className="outline-none relative h-50 [flex:none] max-[760px]:h-45"
      aria-label="Use WASD or arrow keys to drive. Click the car to customize it."
    >
      <div
        ref={props.spawnRef}
        className="absolute left-[50%] top-[50%] w-[1px] h-[1px]"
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
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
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
      <main className="w-[min(100%_-_64px,_1120px)] mx-auto pb-24 max-[760px]:w-[min(100%_-_36px,_560px)] max-[760px]:pb-15">
        <div className="min-h-[max(660px,_calc(100svh_-_var(--site-nav-height)_-_var(--home-section-nav-height)))] flex flex-col justify-center py-8 max-[760px]:py-6">
          <section
            className="flex flex-col items-center gap-6 w-full max-w-168 mx-auto mt-0 mb-8 text-center max-[760px]:gap-4 max-[760px]:mb-6 max-[760px]:[&_.home-hand-note]:hidden"
            aria-labelledby="home-title"
          >
            <div className="relative w-70 h-45 max-[760px]:w-62 max-[760px]:h-[158px]">
              <JoyRideLogo
                animateOnEnter
                style={{ color: 'var(--foreground)' }}
                data-jr-burnable=""
                data-jr-burnable-burn-seconds="12"
                className="block h-full w-full"
              />
              <HandwrittenNote className="absolute w-[150px] [right:calc(100%_+_10px)] top-13 [&_.home-hand-note-text]:rotate-[-7deg]">
                Yes, even the logo. Hold <Key>3</Key>.
              </HandwrittenNote>
            </div>
            <div className="relative w-max max-w-full">
              <h1
                id="home-title"
                data-jr-breakable=""
                data-jr-burnable=""
                className="m-0 text-[clamp(32px,_4vw,_44px)] font-semibold tracking-[-0.065em] leading-[1.04] max-[760px]:text-[32px]"
              >
                The page less traveled.
              </h1>
              <HandwrittenNote className="absolute w-[158px] [left:calc(100%_+_48px)] top-2 [&_.home-hand-note-text]:rotate-[6deg] max-[1100px]:relative max-[1100px]:left-auto max-[1100px]:top-auto max-[1100px]:w-max max-[1100px]:max-w-full max-[1100px]:[margin:16px_0_2px_auto] max-[1100px]:text-[22px] max-[1100px]:[&_.home-hand-note-text]:rotate-[4deg]">
                This headline is fair game. Try <Key>2</Key>.
              </HandwrittenNote>
            </div>
            <div className="w-full pb-[3px]">
              <p
                data-jr-pushable=""
                className="mx-auto mt-0 mb-6 max-w-105 text-muted-foreground text-[15px] leading-[1.75] max-[760px]:max-w-75 max-[760px]:text-[13px] max-[760px]:mb-[22px]"
              >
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
                <a
                  className="inline-flex items-center gap-1 mt-[10px] text-muted-foreground text-xs underline [text-underline-offset:3px] [&_svg]:w-[13px] [&_svg]:h-[13px]"
                  href={`${base}llms.txt`}
                >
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
        <section
          className="mt-22 py-14 px-0 border-t border-border [&>p:not(.home-eyebrow)]:max-w-135 [&>p:not(.home-eyebrow)]:[margin:0_0_24px] [&>p:not(.home-eyebrow)]:text-muted-foreground [&>p:not(.home-eyebrow)]:text-sm [&>p:not(.home-eyebrow)]:leading-[1.75]"
          aria-labelledby="home-outro-heading"
          data-jr-ui=""
        >
          <p className="home-eyebrow flex items-center gap-2 m-0 mb-4 text-muted-foreground text-[11px] font-semibold tracking-[0.12em] uppercase max-[760px]:text-[9px] max-[760px]:mb-3">
            Your page is next
          </p>
          <h2
            id="home-outro-heading"
            className="my-3 mx-0 text-[clamp(26px,_4vw,_40px)] leading-[1.15] font-[550] tracking-[-0.045em] [text-wrap:balance]"
          >
            Make your page the playground.
          </h2>
          <p>Add the script, choose what reacts, and give visitors something to play with.</p>
          <div className="flex flex-wrap items-center gap-[10px]">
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
        mounted &&
        createPortal(
          <Button
            type="button"
            variant="ghost"
            className="fixed [right:max(18px,_env(safe-area-inset-right))] [bottom:max(18px,_env(safe-area-inset-bottom))] h-auto py-2 px-[14px] gap-[9px] [font:600_24px/1_'Caveat',_'Segoe_Print',_cursive] bg-transparent text-foreground shadow-none [&_kbd]:[font:inherit] hover:[background:color-mix(in_srgb,_var(--foreground)_7%,_transparent)] max-[640px]:[right:max(10px,_env(safe-area-inset-right))] max-[640px]:[bottom:max(10px,_env(safe-area-inset-bottom))] max-[640px]:py-[7px] max-[640px]:px-[11px] max-[640px]:text-[21px]"
            data-jr-ui=""
            data-jr-foreground=""
            onClick={props.onClear}
            aria-label="Clear screen (C)"
            title="Clear effects and restore the playground without moving your car"
          >
            <span>
              <span className="">
                <Kbd>C</Kbd> to{' '}
              </span>
              clear screen
            </span>
          </Button>,
          document.body,
        )}
      <footer
        className="w-[min(100%_-_64px,_1120px)] mx-auto border-t border-border [padding-block:28px_34px] flex items-center flex-wrap gap-[14px] max-[760px]:w-[min(100%_-_36px,_560px)] max-[760px]:gap-[10px]"
        data-jr-ui=""
      >
        <a
          href="#top"
          className="block w-27 h-12 max-[760px]:w-21 max-[760px]:h-10"
          aria-label="Joy Ride home"
        >
          <JoyRideLogo className="h-full w-full" />
        </a>
        <span className="text-muted-foreground text-[11px] mr-auto">Open source browser toy</span>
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
