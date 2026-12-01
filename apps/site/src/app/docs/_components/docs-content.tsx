'use client';

import { useState } from 'react';
import { Documentation, type DocumentationLocation } from '@joy-ride/ui/documentation';
import { SiteNavbar } from '../../../components/site-navbar';
import { useDemoTheme } from '../../../hooks/use-demo-theme';

export function DocsPage() {
  const [theme, toggleTheme] = useDemoTheme();
  const [location, setLocation] = useState<DocumentationLocation>({ chapter: '', anchor: '' });
  const [searchTarget, setSearchTarget] = useState<HTMLDivElement | null>(null);

  return (
    <div
      className="min-h-[100dvh] flex flex-col [&_.joy-docs]:h-auto [&_.joy-docs]:min-h-[calc(100dvh_-_240px)] [&_.joy-docs]:overflow-visible [&_.joy-docs]:items-start [&_.joy-docs-navigation]:sticky [&_.joy-docs-navigation]:[top:calc(var(--site-nav-height)_+_24px)] [&_.joy-docs-navigation]:self-start [&_.joy-docs-navigation]:max-h-[calc(100dvh_-_var(--site-nav-height)_-_96px)] [&_.joy-docs-navigation]:pt-6 [&_.joy-docs-article]:overflow-visible [&_.joy-docs-article]:[padding-block:28px_40px] max-[800px]:[&_.joy-docs-navigation]:relative max-[800px]:[&_.joy-docs-navigation]:top-auto max-[800px]:[&_.joy-docs-navigation]:max-h-[min(360px,_65dvh)] max-[800px]:[&_.joy-docs-navigation]:p-3"
      data-jr-theme={theme}
    >
      <SiteNavbar page="docs" theme={theme} onTheme={toggleTheme} />
      <main className="mx-auto w-[calc(100%-64px)] max-w-280 max-[800px]:w-[calc(100%-36px)] max-[800px]:max-w-140">
        <div className="flex flex-wrap items-center justify-between gap-5 pt-11 pb-7 max-[800px]:pt-7 max-[800px]:pb-6">
          <h1 className="m-0 text-[clamp(28px,3vw,40px)] font-[650] tracking-[-0.055em]">
            Documentation
          </h1>
          <div
            className="flex w-70 min-w-0 items-center gap-3 max-[800px]:w-full"
            ref={setSearchTarget}
          />
        </div>
        <div className="border-t border-border pb-20 [&_.joy-docs-navigation]:pl-0 [&_.joy-docs-article]:pl-7 max-[800px]:[&_.joy-docs-article]:px-0">
          <Documentation
            location={location}
            onNavigate={setLocation}
            scrollMode="page"
            searchTarget={searchTarget}
          />
        </div>
      </main>
    </div>
  );
}
