import { useRef } from 'react';
import { PlaygroundExample } from './playground-example';
import { sectionClassName, Key, SectionHeading, type HomeContentProps } from './shared';

export function FirePlayground({ props }: { props: HomeContentProps }) {
  const chainEntry = useRef<HTMLDivElement>(null);
  return (
    <section id="fire" className={sectionClassName} aria-labelledby="fire-heading">
      <SectionHeading id="fire-heading" number="04" title="Fire">
        Hold 3 to ignite a word, an illustration, or a puddle of oil. Let go and watch nearby
        materials catch.
      </SectionHeading>
      <div className="mt-9 max-[760px]:mt-6" key={props.resetKey}>
        <PlaygroundExample
          id="fire-text"
          index="04.1"
          kind="Text"
          title="Across separate words"
          description="Light one word and watch the next one catch. Separate elements can spread fire to each other."
          code={
            '<span\n  data-jr-burnable\n>\n  SPARK\n</span>\n<span\n  data-jr-burnable\n>\n  SPREADS\n</span>'
          }
          hint={
            <>
              Hold <Key>3</Key> on the first word, then let go.
            </>
          }
          onDriveHere={props.onDriveHere}
        >
          <div className="flex flex-wrap justify-center gap-[10px] text-[#a54f34] text-[clamp(27px,_3vw,_39px)] font-[850] tracking-[-0.04em] dark:text-[#f0b49e]">
            <span data-jr-burnable>SPARK</span>
            <span data-jr-burnable>SPREADS</span>
          </div>
        </PlaygroundExample>
        <PlaygroundExample
          id="fire-svg"
          index="04.2"
          kind="SVG"
          title="Through vector artwork"
          description="Fire follows the lines of the illustration and gradually burns away the artwork."
          code={
            '<svg\n  viewBox="0 0 160 120"\n  data-jr-burnable\n>\n  <path d="M8 60 46 44 73 8 89 48 144 28 118 66 152 106 92 86 64 116 54 78Z" />\n</svg>'
          }
          hint={
            <>
              Hold <Key>3</Key> near a tip of the shape.
            </>
          }
          onDriveHere={props.onDriveHere}
        >
          <svg
            data-jr-burnable
            className="w-[min(70%,_190px)] h-auto [fill:#ae593a] dark:[fill:#efb395]"
            viewBox="0 0 160 120"
            role="img"
            aria-label="Burnable branching SVG artwork"
          >
            <path d="M8 60 46 44 73 8 89 48 144 28 118 66 152 106 92 86 64 116 54 78Z" />
          </svg>
        </PlaygroundExample>
        <PlaygroundExample
          id="fire-liquid"
          index="04.3"
          kind="Liquid"
          title="Across a wet fuel puddle"
          description="A puddle keeps its shape as it burns. The flames can spread from fuel to nearby burnable objects."
          code={'<div\n  data-jr-liquid="oil"\n>\n  OIL\n</div>'}
          hint={
            <>
              Hold <Key>3</Key> toward the oil puddle.
            </>
          }
          onDriveHere={props.onDriveHere}
          demoLabel="Live oil fire"
        >
          <div
            id="oil-demo"
            data-jr-liquid="oil"
            className="flex items-center justify-center gap-[18px] min-w-[190px] min-h-19 rounded-[48%] bg-[#211d1a] text-muted-foreground [font:700_15px_var(--font-mono,_monospace)] tracking-[0.12em]"
            aria-hidden="true"
          >
            <span>OIL</span>
            <span>→</span>
            <span>FIRE</span>
          </div>
        </PlaygroundExample>
        <PlaygroundExample
          id="fire-chain"
          index="04.4"
          kind="Mixed materials"
          title="A chain reaction"
          description="Start at the word and watch fire travel through paint, fuel, and artwork. Different materials make one chain reaction."
          code={
            '<span\n  data-jr-burnable\n>\n  INK\n</span>\n<div\n  data-jr-burnable\n  style="background: #e03139"\n>\n  SURFACE\n</div>\n<div\n  data-jr-combustible\n  data-jr-combustible-health="70"\n>\n  FUEL\n</div>\n<svg\n  data-jr-burnable\n  viewBox="0 0 80 80"\n>\n  <path d="M40 2 49 28 77 28 55 45 63 75 40 58 17 75 25 45 3 28 31 28Z" />\n</svg>'
          }
          hint={
            <>
              Tap <Key>3</Key> on INK, release, and watch the fire pass along.
            </>
          }
          onDriveHere={() => chainEntry.current && props.onDriveHere(chainEntry.current)}
        >
          <div className="relative flex items-center justify-center gap-2 w-full [&>.home-fire-div]:w-18 [&>.home-fire-div]:h-18 [&>.home-fire-div]:text-xs">
            <div
              ref={chainEntry}
              className="home-fire-chain-entry absolute left-[-70px] top-[50%] w-[1px] h-[1px]"
              aria-hidden="true"
            />
            <span
              data-jr-burnable
              className="text-[#a54f34] text-[38px] font-[850] dark:text-[#f0b49e]"
            >
              INK
            </span>
            <div
              className="home-fire-div grid [place-items:center] w-[130px] h-[130px] rounded-[8px] bg-[#ad4b32] text-[#fff0de] text-[21px] font-[850] tracking-[0.1em]"
              data-jr-burnable
            >
              SURFACE
            </div>
            <div
              className="home-fire-div grid [place-items:center] w-[130px] h-[130px] rounded-[8px] bg-[#ad4b32] text-[#fff0de] text-[21px] font-[850] tracking-[0.1em]"
              data-jr-combustible
              data-jr-combustible-health="70"
            >
              FUEL
            </div>
            <svg
              data-jr-burnable
              viewBox="0 0 80 80"
              role="img"
              aria-label="Burnable star after the fuel div"
              className="w-[78px] h-[78px] [fill:#ae593a] dark:[fill:#efb395]"
            >
              <path d="M40 2 49 28 77 28 55 45 63 75 40 58 17 75 25 45 3 28 31 28Z" />
            </svg>
          </div>
        </PlaygroundExample>
      </div>
    </section>
  );
}
