import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Metadata } from 'next';
import { VehicleCreatorPage } from './_components/vehicle-creator-page';
import { siteUrl } from '../../lib/site';

export const metadata: Metadata = {
  title: 'Create Vehicle',
  description:
    'Make your own Joy Ride vehicle. Bring an image, tune its handling, take a test drive, and copy the code to use it on your page.',
  alternates: { canonical: `${siteUrl}vehicle-creator/` },
};

export default async function Page() {
  const imagePrompt = await readFile(
    join(process.cwd(), '../../skills/add-vehicle/image-prompt.md'),
    'utf8',
  );
  return <VehicleCreatorPage imagePrompt={imagePrompt} />;
}
