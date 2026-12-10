import { Button } from '@joy-ride/ui/controls';
import { GithubLogoIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { ThemeToggle } from './theme-toggle';
import { SiteBrand } from './site-brand';
import type { DemoTheme } from '../hooks/use-demo-theme';
import { siteBase } from '../lib/site';

const navLink =
  'inline-flex items-center justify-center whitespace-nowrap text-muted-foreground no-underline hover:text-foreground';

type SiteNavbarProps = {
  page: 'home' | 'docs' | 'creator';
  theme: DemoTheme;
  onTheme: () => void;
  onEmbed?: () => void;
};

export const SiteNavbar = ({ page, theme, onTheme, onEmbed }: SiteNavbarProps) => (
  // Documentation uses this hook to account for the sticky header when scrolling.
  <header
    className="home-header sticky top-0 z-10 bg-background"
    data-jr-ui=""
    data-jr-foreground=""
  >
    <nav
      aria-label="Main navigation"
      className="mx-auto flex min-h-[var(--site-nav-height)] w-[calc(100%-64px)] max-w-280 items-center justify-between gap-4 max-[760px]:w-[calc(100%-36px)] max-[760px]:max-w-140 max-[760px]:gap-2 max-[760px]:py-1.5 max-[480px]:w-[calc(100%-24px)] max-[480px]:gap-1"
    >
      <SiteBrand home={page === 'home'} />
      <div className="flex items-center gap-2 max-[760px]:gap-0.5 max-[480px]:gap-0">
        <Link
          href="/docs/"
          className={` ${navLink} px-3 py-2 text-[13px] aria-[current=page]:font-semibold aria-[current=page]:text-foreground max-[760px]:px-[5px] max-[760px]:text-xs max-[480px]:px-1 max-[480px]:text-[11px] `}
          aria-current={page === 'docs' ? 'page' : undefined}
        >
          <span className="max-[760px]:hidden">Documentation</span>
          <span className="hidden max-[760px]:inline">Docs</span>
        </Link>
        <Link
          href="/vehicle-creator/"
          prefetch={false}
          aria-label="Create Vehicle"
          className={`${navLink} px-3 py-2 text-[13px] aria-[current=page]:font-semibold aria-[current=page]:text-foreground max-[760px]:px-[5px] max-[760px]:text-xs max-[480px]:px-1 max-[480px]:text-[11px]`}
          aria-current={page === 'creator' ? 'page' : undefined}
        >
          <span className="max-[760px]:hidden">Create Vehicle</span>
          <span className="hidden max-[760px]:inline">Create</span>
        </Link>
        <a
          href="https://github.com/jakiestfu/joy-ride"
          className={` ${navLink} size-9 max-[400px]:hidden `}
          aria-label="Joy Ride on GitHub"
          title="GitHub"
          target="_blank"
          rel="noopener noreferrer"
        >
          <GithubLogoIcon size={22} weight="fill" aria-hidden="true" />
        </a>
        <ThemeToggle theme={theme} onClick={onTheme} variant="ghost" />
        <Button
          size="lg"
          className="ml-2 h-10 min-w-24 text-sm max-[760px]:ml-1 max-[760px]:h-9 max-[760px]:min-w-18 max-[480px]:min-w-16 max-[480px]:px-2.5 max-[480px]:text-[13px]"
          onClick={onEmbed ?? (() => window.location.assign(`${siteBase}?jr-embed=1`))}
        >
          Install
        </Button>
      </div>
    </nav>
  </header>
);
