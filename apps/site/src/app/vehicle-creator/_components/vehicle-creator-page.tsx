'use client';

import dynamic from 'next/dynamic';
import { SiteNavbar } from '../../../components/site-navbar';
import { useDemoTheme } from '../../../hooks/use-demo-theme';

const VehicleEditorApp = dynamic(
  () => import('./vehicle-editor-app').then((module) => module.VehicleEditorApp),
  {
    ssr: false,
    loading: () => (
      <p className="p-6 text-sm text-muted-foreground" role="status">
        Loading Create Vehicle…
      </p>
    ),
  },
);

export function VehicleCreatorPage({ imagePrompt }: { imagePrompt: string }) {
  const [theme, toggleTheme] = useDemoTheme();
  return (
    <div className="min-h-dvh" data-jr-theme={theme}>
      <SiteNavbar page="creator" theme={theme} onTheme={toggleTheme} />
      <main className="mx-auto w-[calc(100%-64px)] max-w-280 pb-12 max-[760px]:w-[calc(100%-36px)]">
        <header className="pt-11 pb-7 max-[760px]:pt-7">
          <h1 className="m-0 text-[clamp(28px,3vw,40px)] font-[650] tracking-[-0.055em]">
            Create Vehicle
          </h1>
          <p className="mt-3 mb-0 max-w-160 text-sm leading-6 text-muted-foreground">
            Make your own vehicle to use on any page. Bring an image or prompt your AI, tune the
            feel, and take it for a spin.
          </p>
        </header>
        <VehicleEditorApp imagePrompt={imagePrompt} />
      </main>
    </div>
  );
}
