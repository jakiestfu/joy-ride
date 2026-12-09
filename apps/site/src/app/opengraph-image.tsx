import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { ImageResponse } from 'next/og';
import { joyRideLogo } from '@joy-ride/ui/brand/logo';

export const alt = 'A Porsche drifting through smoke and skid marks beside the Joy Ride logo.';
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
      <img
        alt=""
        src={`data:image/png;base64,${scene.toString('base64')}`}
        width={896}
        height={320}
        style={{ position: 'absolute', left: 0, top: 160 }}
      />
      <svg
        style={{ position: 'absolute', left: 600, top: 134 }}
        width="470"
        height="302"
        viewBox={joyRideLogo.viewBox}
      >
        <path d={joyRideLogo.path} fill="#fafafa" fillRule="evenodd" />
      </svg>
    </div>,
    size,
  );
};

export default Image;
