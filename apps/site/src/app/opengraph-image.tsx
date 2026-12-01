import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { ImageResponse } from 'next/og';
import { joyRideLogo } from '@joy-ride/ui/brand/logo';

export const alt =
  'Joy Ride — The page less traveled. A Porsche drifting through smoke and skid marks on a dark background.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const dynamic = 'force-static';
export const generateImageMetadata = () => [{ id: 'joy-ride.png', alt, size, contentType }];

const Image = async () => {
  const scene = await readFile(join(process.cwd(), '../../docs/images/scene-1-dark.png'));
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        background: '#0a0a0a',
        color: '#fafafa',
        overflow: 'hidden',
      }}
    >
      <svg
        style={{ position: 'absolute', left: 64, top: 24 }}
        width="410"
        height="264"
        viewBox={joyRideLogo.viewBox}
      >
        <path d={joyRideLogo.path} fill="#fafafa" fillRule="evenodd" />
      </svg>
      <div
        style={{
          position: 'absolute',
          display: 'flex',
          left: 70,
          top: 282,
          fontSize: 32,
          color: '#b5b5b5',
        }}
      >
        The page less traveled.
      </div>
      {/* The capture includes the real game's smoke, brake lights, and tire marks. */}
      <img
        alt=""
        src={`data:image/png;base64,${scene.toString('base64')}`}
        width={1288}
        height={460}
        style={{ position: 'absolute', left: 0, top: 230 }}
      />
    </div>,
    size,
  );
};

export default Image;
