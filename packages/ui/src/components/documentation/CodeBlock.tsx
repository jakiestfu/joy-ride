import { Fragment, useMemo, type CSSProperties, type ReactNode } from 'react';
import { generate, parse, type ParseOptions } from 'sugar-high/core';
import * as javascript from 'sugar-high/lang/javascript';
import * as typescript from 'sugar-high/lang/typescript';
import * as html from 'sugar-high/lang/html';
import * as css from 'sugar-high/lang/css';
import * as json from 'sugar-high/lang/json';
import * as shell from 'sugar-high/lang/shell';
import {
  CodeBlock as ShadcnCodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '../ui/code-block';

export type CodeLanguage =
  'javascript' | 'typescript' | 'jsx' | 'tsx' | 'html' | 'css' | 'json' | 'shell' | 'text';

const grammars: Record<Exclude<CodeLanguage, 'text'>, ParseOptions> = {
  javascript: { tokenize: (code) => javascript.tokenize(code, undefined) },
  typescript,
  jsx: { tokenize: (code) => javascript.tokenize(code, undefined) },
  tsx: typescript,
  html: { ...html, tokenize: (code) => html.tokenize(code, html) },
  css,
  json,
  shell,
};

const lightTokens = {
  '--sh-class': '#704f8e',
  '--sh-identifier': '#282624',
  '--sh-sign': '#77736e',
  '--sh-property': '#1f6173',
  '--sh-entity': '#a55042',
  '--sh-jsxliterals': '#915c20',
  '--sh-string': '#39744f',
  '--sh-keyword': '#a83c45',
  '--sh-comment': '#77736e',
};
const darkTokens = {
  '--sh-class': '#c8a4d6',
  '--sh-identifier': '#eae8e3',
  '--sh-sign': '#a3a09a',
  '--sh-property': '#95bec7',
  '--sh-entity': '#e7a18d',
  '--sh-jsxliterals': '#e5c28c',
  '--sh-string': '#a9cfae',
  '--sh-keyword': '#e7a1aa',
  '--sh-comment': '#a3a09a',
};

const languageNames: Record<CodeLanguage, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  jsx: 'JSX',
  tsx: 'TSX',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  shell: 'Terminal',
  text: 'Text',
};

export type CodeBlockProps = {
  code: string;
  /** Full clipboard text when the displayed example is abbreviated. */
  copyValue?: string;
  language?: CodeLanguage;
  title?: string;
  toolbar?: ReactNode;
  panelId?: string;
  labelledBy?: string;
  theme?: 'light' | 'dark';
  maxHeight?: CSSProperties['maxHeight'];
  height?: CSSProperties['height'];
  compact?: boolean;
  wrap?: boolean;
  copyable?: boolean;
  className?: string;
  propertyLinks?: Readonly<Record<string, string>>;
  onLocalLink?: (anchor: string) => void;
};

export function CodeBlock({
  code,
  copyValue,
  language = 'text',
  title,
  toolbar,
  panelId,
  labelledBy,
  theme,
  maxHeight = 400,
  height,
  compact = false,
  wrap = false,
  copyable = true,
  className = '',
  propertyLinks,
  onLocalLink,
}: CodeBlockProps) {
  const label = title ?? languageNames[language];
  const lines = useMemo(
    () => (language === 'text' ? null : generate(parse(code, grammars[language]))),
    [code, language],
  );
  return (
    <ShadcnCodeBlock
      size={compact ? 'sm' : 'default'}
      className={`${theme === 'dark' ? 'bg-zinc-950 text-zinc-50 border-zinc-800' : theme === 'light' ? 'bg-white text-zinc-900 border-zinc-200' : ''} ${className}`}
      style={theme ? ((theme === 'dark' ? darkTokens : lightTokens) as CSSProperties) : undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') event.stopPropagation();
      }}
    >
      <CodeBlockHeader className="border-b border-border pb-2">
        {toolbar ?? (
          <CodeBlockTitle className="font-mono text-xs">
            {label}
            {title && (
              <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                {languageNames[language]}
              </span>
            )}
          </CodeBlockTitle>
        )}
        {copyable && (
          <CodeBlockActions>
            <CodeBlockCopyButton value={copyValue ?? code} aria-label={`Copy ${label}`} />
          </CodeBlockActions>
        )}
      </CodeBlockHeader>
      <CodeBlockContent
        id={panelId}
        role={labelledBy ? 'tabpanel' : undefined}
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : `${label} example`}
        wrap={wrap}
        style={{ maxHeight, height }}
      >
        {lines
          ? lines.map((line, index) => (
              <Fragment key={index}>
                <span className="min-h-lh">
                  {line.children.map((token, tokenIndex) => {
                    const text = token.children.map((text) => text.value).join('');
                    const next = line.children
                      .slice(tokenIndex + 1)
                      .find((item) => item.tokenType !== 'space');
                    const href =
                      (token.tokenType === 'identifier' || token.tokenType === 'property') &&
                      next?.children.map((text) => text.value).join('') === ':'
                        ? propertyLinks?.[text]
                        : undefined;
                    return (
                      <span
                        key={tokenIndex}
                        className={token.properties.className}
                        style={token.properties.style}
                      >
                        {href ? (
                          <a
                            className="joy-docs-property-link"
                            href={href}
                            onClick={(event) => {
                              if (!onLocalLink || !href.startsWith('#jr-doc-')) return;
                              event.preventDefault();
                              onLocalLink(href.slice(1));
                            }}
                          >
                            {text}
                          </a>
                        ) : (
                          text
                        )}
                      </span>
                    );
                  })}
                </span>
                {index < lines.length - 1 ? '\n' : null}
              </Fragment>
            ))
          : code}
      </CodeBlockContent>
    </ShadcnCodeBlock>
  );
}
