import { Children, isValidElement, memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ListIcon, CaretDownIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react';
import { keyboardControls } from '@joy-ride/engine/input';
import { coreOptionEntries, defaultVehicleHint } from '@joy-ride/engine/playground';
import { Button } from '../ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group';
import { Kbd, KbdGroup } from '../ui/kbd';
import { CodeBlock, type CodeLanguage } from './CodeBlock';
import {
  apiChapters,
  searchDocumentation,
  type DocumentationChapter,
  type DocumentationLocation,
} from '../../documentation/document';

const plugins = [remarkGfm];
const optionPropertyLinks = Object.fromEntries(
  coreOptionEntries.map((entry) => [
    entry.key,
    `#jr-doc-option-${entry.category}-${entry.key.toLowerCase()}`,
  ]),
);
const hintPropertyLinks = {
  ...optionPropertyLinks,
  ...Object.fromEntries(
    Object.keys(defaultVehicleHint).map((key) => [key, '#jr-doc-vehicle-hint']),
  ),
};
const languageAliases: Record<string, CodeLanguage> = {
  ts: 'typescript',
  js: 'javascript',
  sh: 'shell',
  bash: 'shell',
};
const languages = new Set<CodeLanguage>([
  'javascript',
  'typescript',
  'jsx',
  'tsx',
  'html',
  'css',
  'json',
  'shell',
  'text',
]);

function KeyboardControlsReference() {
  return (
    <div
      className="joy-docs-shortcuts my-3 mb-[18px] grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-x-5 gap-y-1"
      aria-label="Default keyboard controls"
    >
      {keyboardControls
        .filter((control) => !control.id.startsWith('slot'))
        .map((control) => (
          <div
            className="joy-docs-shortcut flex min-w-0 items-center justify-between gap-3 border-b border-border py-[5px] [&>[data-slot=kbd-group]]:shrink-0"
            key={control.id}
          >
            <span>{control.label}</span>
            <KbdGroup>
              {control.keys.map((key, index) => (
                <span key={key} className="inline-flex items-center gap-1">
                  {index > 0 && <span aria-hidden="true">/</span>}
                  <Kbd>{key}</Kbd>
                </span>
              ))}
            </KbdGroup>
          </div>
        ))}
      <div className="joy-docs-shortcut flex min-w-0 items-center justify-between gap-3 border-b border-border py-[5px] [&>[data-slot=kbd-group]]:shrink-0">
        <span>Assigned tools</span>
        <KbdGroup>
          <Kbd>1</Kbd>–<Kbd>9</Kbd>
        </KbdGroup>
      </div>
    </div>
  );
}

export const DocumentationChapterContent = memo(function DocumentationChapterContent({
  chapter,
  onLocalLink,
}: {
  chapter: DocumentationChapter;
  onLocalLink?: (anchor: string) => void;
}) {
  const components = useMemo<Components>(() => {
    const heading: Components['h2'] = ({ node, children, ...props }) => {
      const item = chapter.headings.find((item) => item.line === node?.position?.start.line);
      const Tag = `h${item?.depth ?? 2}` as 'h2' | 'h3' | 'h4';
      return (
        <>
          <Tag {...props} id={item?.id} tabIndex={-1}>
            {children}
          </Tag>
          {item?.id === 'jr-doc-keyboard-controls' && <KeyboardControlsReference />}
        </>
      );
    };
    return {
      h2: heading,
      h3: heading,
      h4: heading,
      pre({ children }) {
        const code = Children.toArray(children).find(isValidElement);
        if (!code) return <pre>{children}</pre>;
        const props = code.props as { className?: string; children?: unknown };
        const label = props.className?.replace('language-', '') ?? 'text';
        const name = languageAliases[label] ?? (label as CodeLanguage);
        return typeof props.children === 'string' ? (
          <CodeBlock
            code={props.children.replace(/\n$/, '')}
            language={languages.has(name) ? name : 'text'}
            compact
            maxHeight={320}
            propertyLinks={
              /\b(?:hint|clickToStartHint):\s*\{/.test(props.children)
                ? hintPropertyLinks
                : optionPropertyLinks
            }
            onLocalLink={onLocalLink}
          />
        ) : (
          <pre>{children}</pre>
        );
      },
      table({ children }) {
        return (
          <div
            className="joy-docs-table my-[18px] overflow-x-auto rounded-lg border border-border [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_table]:leading-relaxed [&_:is(th,td)]:border-b [&_:is(th,td)]:border-border [&_:is(th,td)]:px-3 [&_:is(th,td)]:py-2.5 [&_:is(th,td)]:text-left [&_:is(th,td)]:align-top [&_th]:whitespace-nowrap [&_th]:bg-muted [&_th]:font-semibold [&_th]:text-foreground [&_tr:last-child_td]:border-b-0"
            tabIndex={0}
            role="region"
            aria-label="API reference table"
          >
            <table>{children}</table>
          </div>
        );
      },
      a({ href, children, node: _node, ...props }) {
        const external = href?.startsWith('https://');
        return (
          <a
            {...props}
            id={href?.startsWith('#jr-doc-option-') ? href.slice(1) : undefined}
            href={href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer' : undefined}
            onClick={(event) => {
              if (!href?.startsWith('#jr-doc-') || !onLocalLink) return;
              event.preventDefault();
              onLocalLink(href.slice(1));
            }}
          >
            {children}
          </a>
        );
      },
    };
  }, [chapter, onLocalLink]);
  return (
    <div className="joy-docs-prose prose text-base leading-[1.7] text-muted-foreground [overflow-wrap:anywhere]">
      <Markdown remarkPlugins={plugins} components={components} skipHtml>
        {chapter.markdown}
      </Markdown>
    </div>
  );
});

export const Documentation = memo(function Documentation({
  location,
  onNavigate,
  scrollMode = 'panel',
  searchTarget,
}: {
  location: DocumentationLocation;
  onNavigate: (location: DocumentationLocation) => void;
  scrollMode?: 'panel' | 'page';
  searchTarget?: HTMLElement | null;
}) {
  const chapter = apiChapters.find((chapter) => chapter.id === location.chapter) ?? apiChapters[0];
  const content = useRef<HTMLElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const browse = useRef<HTMLButtonElement>(null);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchResults = useMemo(() => searchDocumentation(searchQuery), [searchQuery]);
  const focusRequested = useRef(false);
  const navigate = (chapterId: string, anchor: string) => {
    focusRequested.current = true;
    setNavigationOpen(false);
    setSearchOpen(false);
    setSearchQuery('');
    onNavigate({ chapter: chapterId, anchor });
  };
  useLayoutEffect(() => {
    const article = content.current;
    const target = article?.querySelector<HTMLElement>(`#${location.anchor || chapter.id}`);
    if (!article || !target) return;
    if (scrollMode === 'page') {
      if (!location.chapter) return;
      const headerHeight =
        document.querySelector('.home-header')?.getBoundingClientRect().height ?? 0;
      const toolbarHeight = toolbar.current?.getBoundingClientRect().height ?? 0;
      window.scrollTo({
        top: Math.max(
          0,
          window.scrollY + target.getBoundingClientRect().top - headerHeight - toolbarHeight - 20,
        ),
      });
    } else {
      article.scrollTop +=
        target.getBoundingClientRect().top - article.getBoundingClientRect().top - 20;
    }
    if (focusRequested.current) target.focus({ preventScroll: true });
    focusRequested.current = false;
  }, [location, chapter.id, scrollMode]);
  const searchControls = (
    <>
      <div
        className="joy-docs-search relative ml-auto w-[min(100%,280px)] shrink-0 max-[800px]:w-auto max-[800px]:flex-1"
        onBlur={(event) => {
          if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget as Node))
            setSearchOpen(false);
        }}
      >
        <InputGroup>
          <InputGroupAddon>
            <MagnifyingGlassIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            className="[&::-webkit-search-cancel-button]:hidden"
            type="search"
            aria-label="Search documentation"
            placeholder="Search documentation"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && searchQuery) {
                event.preventDefault();
                event.stopPropagation();
                setSearchQuery('');
                setSearchOpen(false);
              } else if (event.key === 'Enter' && searchResults[0]) {
                event.preventDefault();
                navigate(searchResults[0].chapter, searchResults[0].anchor);
              } else if (event.key === 'ArrowDown' && searchResults.length) {
                event.preventDefault();
                event.currentTarget
                  .closest('.joy-docs-search')
                  ?.querySelector<HTMLButtonElement>('.joy-docs-result')
                  ?.focus();
              }
            }}
          />
          {searchQuery && (
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-5 rounded-sm"
                aria-label="Clear documentation search"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </InputGroupAddon>
          )}
        </InputGroup>
        {searchQuery.trim() && (
          <p className="sr-only" role="status">
            {searchResults.length} documentation results
          </p>
        )}
        {searchOpen && searchQuery.trim() && (
          <div
            className="joy-docs-results absolute top-[calc(100%+6px)] right-0 z-[5] max-h-[min(420px,55vh)] w-[min(420px,calc(100vw-32px))] overflow-auto rounded-lg border border-border bg-popover p-[5px] shadow-lg"
            aria-label="Documentation search results"
          >
            {searchResults.length ? (
              searchResults.map((result) => (
                <button
                  key={result.anchor}
                  type="button"
                  className="joy-docs-result grid w-full cursor-pointer gap-0.5 overflow-hidden rounded-sm px-2.5 py-2 text-left text-foreground hover:bg-muted focus-visible:bg-muted [&_small]:truncate [&_small]:text-[11px] [&_small]:leading-[1.4] [&_small]:text-muted-foreground [&_span]:text-[11px] [&_span]:leading-[1.4] [&_span]:text-muted-foreground [&_strong]:text-xs [&_strong]:font-semibold"
                  onClick={() => navigate(result.chapter, result.anchor)}
                >
                  <span>{result.chapterTitle}</span>
                  <strong>{result.title}</strong>
                  {result.excerpt && <small>{result.excerpt}</small>}
                </button>
              ))
            ) : (
              <p className="m-0 p-3 text-xs text-muted-foreground">No matching sections.</p>
            )}
          </div>
        )}
      </div>
      <Button
        ref={browse}
        variant="outline"
        size="sm"
        className="joy-docs-browse hidden w-fit max-[800px]:flex"
        aria-expanded={navigationOpen}
        aria-controls="jr-docs-navigation"
        onClick={() => setNavigationOpen((open) => !open)}
      >
        <ListIcon /> Browse <CaretDownIcon />
      </Button>
    </>
  );
  return (
    <div
      className={`joy-docs relative grid h-full min-h-0 grid-cols-[190px_minmax(0,1fr)] ${searchTarget ? 'grid-rows-[minmax(0,1fr)]' : 'grid-rows-[auto_minmax(0,1fr)]'} overflow-clip max-[800px]:grid-cols-[minmax(0,1fr)]`}
      data-scroll-mode={scrollMode}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && navigationOpen) {
          event.preventDefault();
          event.stopPropagation();
          setNavigationOpen(false);
          browse.current?.focus();
        }
      }}
    >
      {searchTarget ? (
        createPortal(searchControls, searchTarget)
      ) : (
        <div
          className="joy-docs-toolbar z-[3] col-span-full row-start-1 flex min-w-0 items-center justify-between gap-3 border-b border-border bg-background py-3 pr-[var(--pause-inset,20px)] max-[800px]:flex-wrap max-[800px]:gap-2 max-[800px]:py-2 max-[800px]:pr-4"
          ref={toolbar}
        >
          {searchControls}
        </div>
      )}
      <nav
        id="jr-docs-navigation"
        className={`joy-docs-navigation col-start-1 ${searchTarget ? 'row-start-1 max-[800px]:row-start-1' : 'row-start-2 max-[800px]:row-start-2'} min-w-0 overflow-auto px-[var(--pause-inset,20px)] pt-4 pb-6 text-xs max-[800px]:relative max-[800px]:z-[2] max-[800px]:col-start-1 max-[800px]:m-[6px_16px_0] max-[800px]:hidden max-[800px]:max-h-[min(360px,65%)] max-[800px]:self-start max-[800px]:rounded-lg max-[800px]:border max-[800px]:border-border max-[800px]:bg-popover max-[800px]:p-3 max-[800px]:shadow-lg max-[800px]:data-[open=true]:block`}
        aria-label="API documentation"
        data-open={navigationOpen}
      >
        <p className="joy-docs-nav-label mb-3.5 text-[11px] font-medium text-muted-foreground">
          Reference
        </p>
        <ul className="joy-docs-chapters m-0 list-none space-y-[3px] p-0">
          {apiChapters.map((item) => (
            <li key={item.id}>
              <a
                className="joy-docs-chapter relative block py-1.5 leading-normal text-muted-foreground no-underline transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
                href={`#${item.id}`}
                aria-current={chapter.id === item.id ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigate(item.id, item.id);
                }}
              >
                {item.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <article
        ref={content}
        className={`joy-docs-article col-start-2 ${searchTarget ? 'row-start-1 max-[800px]:row-start-1' : 'row-start-2 max-[800px]:row-start-2'} min-h-0 min-w-0 overflow-auto px-6 pt-4 pb-6 overscroll-contain max-[800px]:col-start-1 max-[800px]:px-4`}
        aria-label={chapter.title}
      >
        <DocumentationChapterContent
          chapter={chapter}
          onLocalLink={(anchor) => {
            const destination = apiChapters.find(
              (item) =>
                item.headings.some((heading) => heading.id === anchor) ||
                (anchor.startsWith('jr-doc-option-') && item.id === 'jr-doc-settings'),
            );
            if (destination) navigate(destination.id, anchor);
            else if (content.current?.querySelector(`#${CSS.escape(anchor)}`))
              navigate(chapter.id, anchor);
          }}
        />
        <p className="joy-docs-next mt-7 border-t border-border pt-5">
          {apiChapters[apiChapters.indexOf(chapter) + 1] && (
            <Button
              variant="outline"
              onClick={() => {
                const next = apiChapters[apiChapters.indexOf(chapter) + 1];
                navigate(next.id, next.id);
              }}
            >
              Next: {apiChapters[apiChapters.indexOf(chapter) + 1].title} →
            </Button>
          )}
        </p>
      </article>
    </div>
  );
});
