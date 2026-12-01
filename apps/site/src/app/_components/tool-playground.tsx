import { useState } from 'react';
import { CodeBlock } from '@joy-ride/ui/code-block';
import { Button } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon } from '@phosphor-icons/react';
import {
  sectionClassName,
  CodeDisclosure,
  Key,
  SectionHeading,
  type HomeContentProps,
} from './shared';

const tools = [
  {
    key: 2,
    action: 'machineGun',
    name: 'Machine gun',
    description: 'Chip away at breakable objects.',
    target: 'breakable',
    targetName: 'breakable text',
  },
  {
    key: 3,
    action: 'flamethrower',
    name: 'Flamethrower',
    description: 'Ignite burnable elements.',
    target: 'fire-text',
    targetName: 'the fire words',
  },
  {
    key: 4,
    action: 'rocket',
    name: 'Rockets',
    description: 'Break objects with a blast.',
    target: 'fire-chain',
    targetName: 'the chain reaction',
  },
  {
    key: 5,
    action: 'ghost',
    name: 'Ghost',
    description: 'Pass through solid obstacles.',
    target: 'solid',
    targetName: 'the wall',
  },
  {
    key: 6,
    action: 'attractor',
    name: 'Attractor',
    description: 'Pull loose pieces toward the car.',
    target: 'pushable',
    targetName: 'loose letters',
  },
  {
    key: 7,
    action: 'lightning',
    name: 'Lightning',
    description: 'Send loose pieces flying.',
    target: 'pushable',
    targetName: 'loose letters',
  },
] as const;

export function ToolPlayground({ props }: { props: HomeContentProps }) {
  const [selectedKey, setSelectedKey] = useState<number>(2);
  const selected = tools.find((tool) => tool.key === selectedKey)!;
  const targetId = `example-${selected.target}`;
  const tryTool = () => {
    const example = document.getElementById(targetId);
    const entry =
      example?.querySelector<HTMLElement>('.home-fire-chain-entry') ??
      example?.querySelector<HTMLElement>('.home-object-entry');
    if (!entry) return;
    example!.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'center',
    });
    props.onDriveHere(entry);
  };
  return (
    <section id="tools" className={sectionClassName} aria-labelledby="tools-heading">
      <SectionHeading id="tools-heading" number="03" title="Tools">
        Choose a tool to jump to a target, then hold its number key. Aim by steering the car.
      </SectionHeading>
      <div
        className="grid grid-cols-[minmax(0,_1.05fr)_minmax(0,_0.95fr)] [gap:clamp(24px,_4vw,_48px)] items-start max-[760px]:grid-cols-[minmax(0,_1fr)] max-[760px]:gap-[26px]"
        data-jr-ui=""
      >
        <div className="grid grid-cols-2 gap-[10px]" role="group" aria-label="Tool controls">
          {tools.map((tool) => (
            <button
              type="button"
              key={tool.key}
              className="flex items-start gap-3 py-[18px] px-[14px] min-w-0 text-left text-foreground bg-card border border-border rounded-[10px] cursor-pointer hover:border-muted-foreground focus-visible:[outline:2px_solid_var(--primary)] focus-visible:[outline-offset:3px] [&[aria-pressed=true]]:border-primary [&[aria-pressed=true]_.home-key]:bg-primary [&[aria-pressed=true]_.home-key]:text-primary-foreground [&[aria-pressed=true]_.home-key]:border-[transparent] [&[aria-pressed=true]_.home-key]:shadow-none [&>span>span]:text-[11px] [&>span>span]:leading-[1.5] [&>span>span]:text-muted-foreground max-[760px]:py-[14px] max-[760px]:px-[10px] max-[760px]:gap-[9px]"
              aria-pressed={selectedKey === tool.key}
              aria-controls="home-tool-config"
              onClick={() => setSelectedKey(tool.key)}
            >
              <Key>{tool.key}</Key>
              <span className="grid gap-[6px]">
                <strong className="text-[13px] font-semibold">{tool.name}</strong>
                <span>{tool.description}</span>
              </span>
            </button>
          ))}
        </div>
        <div
          id="home-tool-config"
          className="min-w-0 [&>.home-object-eyebrow]:mb-[10px] [&>.home-tool-try]:mt-0 [&>.home-tool-try]:items-start [&>.home-tool-try]:flex-col"
        >
          <div className="home-tool-try flex flex-wrap items-center gap-[14px] mt-[18px]">
            <Button size="sm" onClick={tryTool}>
              Try {selected.name.toLowerCase()} <ArrowUpRightIcon />
            </Button>
            <span className="text-xs leading-[1.8] text-muted-foreground">
              Hold <Key>{selected.key}</Key> near {selected.targetName}.
            </span>
          </div>
          <CodeDisclosure label="Configure this tool">
            <CodeBlock
              title="tools.js"
              language="javascript"
              compact
              wrap
              code={`await ride.ready;\nride.player.update({\n  slots: {\n    ${selected.key}: { action: '${selected.action}', activation: 'hold' },\n  },\n});`}
            />
          </CodeDisclosure>
        </div>
      </div>
      <div
        className="flex flex-wrap [gap:18px_28px] mt-[26px] pt-[18px] border-t border-border [&_a:hover]:text-foreground [&_a:hover]:underline [&_a:hover]:[text-underline-offset:4px]"
        data-jr-ui=""
      >
        <a href="#liquids" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Key>1</Key> Eject a liquid
        </a>
        <a
          href="#example-engine-audio"
          className="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <Key>H</Key> Horn
        </a>
        <a
          href="#example-engine-slow-mo"
          className="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <Key>V</Key> Slow motion
        </a>
      </div>
    </section>
  );
}
