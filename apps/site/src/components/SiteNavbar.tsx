import { JoyRideLogo } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { ArrowUpRightIcon } from '@phosphor-icons/react';
import { ThemeToggle } from './ThemeToggle';
import type { DemoTheme } from '../theme';

const base = import.meta.env.BASE_URL;

type SiteNavbarProps = {
  page: 'home' | 'docs';
  theme: DemoTheme;
  onTheme: () => void;
  onEmbed?: () => void;
};

export function SiteNavbar({ page, theme, onTheme, onEmbed }: SiteNavbarProps) {
  return (
    <header className="home-header" data-jr-ui="" data-jr-foreground="">
      <nav aria-label="Main navigation" className="home-nav">
        <a href={page === 'home' ? '#top' : base} className="home-brand" aria-label="Joy Ride home">
          <JoyRideLogo className="h-full w-full" />
        </a>
        <div className="site-nav-items">
          <a
            href={base}
            className="home-nav-link"
            aria-current={page === 'home' ? 'page' : undefined}
          >
            Play
          </a>
          <a
            href={`${base}docs/`}
            className="home-nav-link"
            aria-current={page === 'docs' ? 'page' : undefined}
          >
            Documentation
          </a>
          <a
            href="https://github.com/jakiestfu/joy-ride"
            className="home-nav-link"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
          <Button
            variant="secondary"
            size="sm"
            className="site-nav-embed"
            onClick={onEmbed ?? (() => window.location.assign(`${base}?jr-embed=1`))}
          >
            Add to your site
            <ArrowUpRightIcon />
          </Button>
          <span className="site-nav-theme">
            <ThemeToggle theme={theme} onClick={onTheme} variant="ghost" />
          </span>
        </div>
      </nav>
    </header>
  );
}
