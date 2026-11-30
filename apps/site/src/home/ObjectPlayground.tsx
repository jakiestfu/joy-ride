import { useRef, type ReactNode } from 'react';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { Button } from '@joy-ride/ui/controls';
import { SiteAnt } from './SiteAnt';
import { PlaygroundExample } from './PlaygroundExample';
import { SectionHeading, DriveHere, Key, type HomeContentProps } from './shared';

type Example = {
  id: string;
  kind: string;
  title: string;
  description: string;
  code: string;
  hint: ReactNode;
  children: ReactNode;
};
const examples: readonly Example[] = [
  {
    id: 'breakable',
    kind: 'Breakable',
    title: 'Break text into pieces',
    description: 'Text and SVG artwork break where they are hit.',
    code: '<h3\n  data-jr-breakable\n>\n  BREAK THIS\n</h3>',
    hint: (
      <>
        Hold <Key>2</Key> to shoot · <Key>4</Key> for a rocket.
      </>
    ),
    children: (
      <h3 data-jr-breakable className="home-object-type">
        BREAK THIS
      </h3>
    ),
  },
  {
    id: 'pushable',
    kind: 'Pushable',
    title: 'Move individual letters',
    description: 'Each character moves independently when hit or pulled.',
    code: '<h3\n  data-jr-pushable\n>\n  MOVE ME\n</h3>',
    hint: (
      <>
        Bump the letters · <Key>6</Key> attract · <Key>7</Key> lightning.
      </>
    ),
    children: (
      <h3 data-jr-pushable className="home-object-type home-object-loose">
        MOVE ME
      </h3>
    ),
  },
  {
    id: 'paint',
    kind: 'Paint',
    title: 'Turn color into tire tracks',
    description:
      'Drive through a colored element to coat your tires. Mix colors and leave tracks across the page.',
    code: '<div\n  data-jr-liquid="paint"\n  style="background: #e03139; width: 144px; height: 144px;"\n>\n</div>\n\n<button\n  data-jr-liquid="paint"\n  class="rounded-xl bg-sky-500 px-6 py-4 text-white"\n>\n  Blue paint\n</button>\n<button\n  data-jr-liquid="paint"\n  class="rounded-xl bg-amber-400 px-6 py-4 text-black"\n>\n  Yellow paint\n</button>',
    hint: <>Drive through blue, then yellow. The paint on your tires mixes into green.</>,
    children: null,
  },
  {
    id: 'crushable',
    kind: 'Crushable',
    title: 'Crush an image',
    description:
      'Drive over an image to reveal its crushed version. Add a colored spill for a messy finish.',
    code: '<div\n  class="ant"\n  data-jr-crushable\n  data-jr-crushable-crushed-class="is-crushed"\n  data-jr-crushable-crushed-paint-color="#8caa27"\n>\n  <img class="alive" src="ant.webp" alt="Ant" />\n  <img class="crushed" src="ant-crushed.webp" alt="" />\n</div>\n\n<style>\n  .ant .crushed { display: none; }\n  .ant.is-crushed .alive { display: none; }\n  .ant.is-crushed .crushed { display: block; }\n</style>',
    hint: <>Drive over the ants. Cover at least half to crush one.</>,
    children: (
      <div className="site-ant-colony home-object-colony" aria-label="Seven crushable ant divs">
        {Array.from({ length: 7 }, (_, index) => (
          <SiteAnt key={index} index={index} />
        ))}
      </div>
    ),
  },
  {
    id: 'solid',
    kind: 'Solid',
    title: 'Make an obstacle',
    description: 'The car and loose pieces collide with this element.',
    code: '<div\n  data-jr-solid\n>\n  WALL\n</div>',
    hint: (
      <>
        Drive into the wall. Hold <Key>5</Key> to pass through in ghost mode.
      </>
    ),
    children: (
      <div data-jr-solid className="home-tool-wall">
        <span>WALL</span>
      </div>
    ),
  },
];

function PaintElements({ props }: { props: HomeContentProps }) {
  const buttonsEntry = useRef<HTMLDivElement>(null);
  return (
    <div className="home-object-paint-scene">
      <div
        data-jr-liquid="paint"
        style={{ background: '#e03139', width: 144, height: 144 }}
        aria-label="Red paint div"
      />
      <div className="home-object-paint-buttons">
        <div ref={buttonsEntry} className="home-paint-buttons-entry" aria-hidden="true" />
        <button
          type="button"
          data-jr-liquid="paint"
          className="rounded-xl bg-sky-500 px-6 py-4 text-white"
        >
          Blue paint
        </button>
        <button
          type="button"
          data-jr-liquid="paint"
          className="rounded-xl bg-amber-400 px-6 py-4 text-black"
        >
          Yellow paint
        </button>
      </div>
      <div className="home-paint-buttons-action" data-jr-ui="">
        <DriveHere target={buttonsEntry} onDriveHere={props.onDriveHere} />
        <span>Try both paint colors</span>
      </div>
    </div>
  );
}

export function ObjectPlayground({ props }: { props: HomeContentProps }) {
  return (
    <section id="objects" className="home-section" aria-labelledby="objects-heading">
      <SectionHeading
        id="objects-heading"
        number="02"
        title="Objects"
        action={
          <Button variant="ghost" size="sm" onClick={props.onReset}>
            <ArrowCounterClockwiseIcon />
            Reset playground
          </Button>
        }
      >
        Turn ordinary text, artwork, and buttons into things you can break, push, paint, or crush.
        Choose “Drive here” to try an example.
      </SectionHeading>
      <div className="home-object-rows" key={props.resetKey}>
        {examples.map((example, index) => (
          <PlaygroundExample
            key={example.id}
            {...example}
            index={`02.${index + 1}`}
            onDriveHere={props.onDriveHere}
          >
            {example.id === 'paint' ? <PaintElements props={props} /> : example.children}
          </PlaygroundExample>
        ))}
      </div>
    </section>
  );
}
