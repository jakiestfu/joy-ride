import Link from 'next/link';
import { JoyRideLogo } from '@joy-ride/ui/brand';
import packageManifest from '../../../../package.json';

export const SiteBrand = ({ home = false }: { home?: boolean }) => (
  <div className="flex items-center gap-3 max-[760px]:flex-col max-[760px]:gap-0 relative">
    <Link
      href={home ? '#top' : '/'}
      className="block h-12 w-27 max-[760px]:h-10 max-[760px]:w-21 max-[480px]:h-9 max-[480px]:w-15"
      aria-label="Joy Ride home"
    >
      <JoyRideLogo className="size-full" />
    </Link>
    <span
      className="text-[11px] text-muted-foreground tabular-nums max-[760px]:text-[9px] max-[760px]:leading-3 font-mono absolute left-full bottom-0"
      aria-label={`Version ${packageManifest.version}`}
    >
      v{packageManifest.version}
    </span>
  </div>
);
