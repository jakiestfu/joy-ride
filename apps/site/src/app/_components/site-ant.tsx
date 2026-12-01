import Image from 'next/image';
import alive from '../../assets/ants/ant.webp';
import crushed from '../../assets/ants/ant-crushed.webp';
/** Site artwork only: the engine sees an ordinary crushable div. */
export function SiteAnt({ index = 0 }: { index?: number }) {
  const positions = [
    [10, 22, -24],
    [34, 14, 12],
    [63, 21, -48],
    [84, 53, 70],
    [48, 65, 28],
    [18, 76, -7],
    [73, 83, -32],
  ];
  const [left, top, rotate] = positions[index % positions.length];
  return (
    <div
      className="absolute w-12 h-12 -m-6 [&_img]:block [&_img]:w-full [&_img]:h-full [&_img]:object-contain [&_img]:pointer-events-none [&_img]:select-none [&_.site-ant-crushed]:hidden [&.is-crushed_.site-ant-alive]:hidden [&.is-crushed_.site-ant-crushed]:block"
      role="img"
      aria-label="Crushable ant"
      data-jr-id={`home-ant-${index}`}
      data-jr-crushable=""
      data-jr-crushable-crushed-class="is-crushed"
      data-jr-crushable-crushed-paint-color="#8caa27"
      style={{ left: `${left}%`, top: `${top}%`, rotate: `${rotate}deg` }}
    >
      <Image className="site-ant-alive" src={alive} alt="" draggable={false} fill sizes="48px" />
      <Image
        className="site-ant-crushed"
        src={crushed}
        alt=""
        draggable={false}
        fill
        sizes="48px"
      />
    </div>
  );
}
