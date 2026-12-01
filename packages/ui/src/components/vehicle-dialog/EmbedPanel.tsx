import { useState } from 'react';
import { EmbedSettings } from '../embed/EmbedSettings';
import { CodeBlock } from '../documentation/CodeBlock';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import type { VehiclePopoverProps } from './types';
export function EmbedPanel({ embed }: { embed: NonNullable<VehiclePopoverProps['embed']> }) {
  const [codeTab, setCodeTab] = useState<'html' | 'async' | 'npm' | 'react' | 'bookmarklet'>(
    'html',
  );
  const formats = {
    html: { code: embed.html, language: 'html', title: 'HTML embed' },
    async: { code: embed.async, language: 'javascript', title: 'CDN' },
    npm: { code: embed.npm, language: 'javascript', title: 'JavaScript' },
    react: { code: embed.react ?? '', language: 'tsx', title: 'React' },
    bookmarklet: { code: embed.bookmarklet, language: 'javascript', title: 'Bookmarklet URL' },
  } as const;
  const selected = formats[codeTab];
  return (
    <section className="min-h-full px-3 py-2.5 text-sm">
      {embed.error ? (
        <p role="alert">{embed.error}</p>
      ) : (
        <>
          <Tabs
            value={codeTab}
            onValueChange={(value) => setCodeTab(value as typeof codeTab)}
            className="my-2.5 gap-0"
          >
            <TabsList className="w-full" aria-label="Embed format">
              <TabsTrigger value="html" className="text-sm">
                HTML
              </TabsTrigger>
              <TabsTrigger value="async" className="text-sm">
                CDN
              </TabsTrigger>
              <TabsTrigger value="npm" className="text-sm">
                JavaScript
              </TabsTrigger>
              <TabsTrigger value="react" className="text-sm" disabled={!embed.react}>
                React
              </TabsTrigger>
              <TabsTrigger value="bookmarklet" className="text-sm">
                Bookmarklet
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {(codeTab === 'npm' || codeTab === 'react') && (
            <div className="mb-3">
              <CodeBlock
                code="npm install @joy-ride/game"
                language="shell"
                title="Install the package"
                compact
              />
            </div>
          )}
          <CodeBlock
            code={selected.code}
            language={selected.language}
            title={selected.title}
            compact
            maxHeight={210}
            wrap={codeTab === 'html' || codeTab === 'bookmarklet'}
          />
        </>
      )}
      {embed.configuration && embed.onConfigure && (
        <EmbedSettings value={embed.configuration} onChange={embed.onConfigure} />
      )}
    </section>
  );
}
