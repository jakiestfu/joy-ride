import { useState } from 'react';
import { Documentation, type DocumentationLocation } from '@joy-ride/ui/documentation';
import packageManifest from '../../../../package.json';
import { SiteNavbar } from '../components/SiteNavbar';
import { useDemoTheme } from '../theme';

export function DocsPage() {
  const [theme, toggleTheme] = useDemoTheme();
  const [location, setLocation] = useState<DocumentationLocation>({ chapter: '', anchor: '' });
  const [searchTarget, setSearchTarget] = useState<HTMLDivElement | null>(null);

  return (
    <div className="docs-page" data-jr-theme={theme}>
      <SiteNavbar page="docs" theme={theme} onTheme={toggleTheme} />
      <main className="docs-main">
        <div className="docs-heading">
          <div className="docs-title-row">
            <h1>Documentation</h1>
            <span>v{packageManifest.version}</span>
          </div>
          <div className="docs-heading-controls" ref={setSearchTarget} />
        </div>
        <div className="docs-content">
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
