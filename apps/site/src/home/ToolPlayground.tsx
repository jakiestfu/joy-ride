import { useState } from 'react';
import { CodeBlock } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon } from '@phosphor-icons/react';
import { CodeDisclosure, Key, SectionHeading, type HomeContentProps } from './shared';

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
    <section id="tools" className="home-section" aria-labelledby="tools-heading">
      <SectionHeading id="tools-heading" number="03" title="Tools">
        Choose a tool to jump to a target, then hold its number key. Aim by steering the car.
      </SectionHeading>
      <div className="home-tool-layout" data-jr-ui="">
        <div className="home-tool-picker" role="group" aria-label="Tool controls">
          {tools.map((tool) => (
            <button
              type="button"
              key={tool.key}
              className="home-tool-choice"
              aria-pressed={selectedKey === tool.key}
              aria-controls="home-tool-config"
              onClick={() => setSelectedKey(tool.key)}
            >
              <Key>{tool.key}</Key>
              <span>
                <strong>{tool.name}</strong>
                <span>{tool.description}</span>
              </span>
            </button>
          ))}
        </div>
        <div id="home-tool-config" className="home-tool-config">
          <div className="home-tool-try">
            <Button size="sm" onClick={tryTool}>
              Try {selected.name.toLowerCase()} <ArrowUpRightIcon />
            </Button>
            <span>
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
      <div className="home-tool-more" data-jr-ui="">
        <a href="#liquids">
          <Key>1</Key> Eject a liquid
        </a>
        <a href="#example-engine-audio">
          <Key>H</Key> Horn
        </a>
        <a href="#example-engine-slow-mo">
          <Key>V</Key> Slow motion
        </a>
      </div>
    </section>
  );
}
