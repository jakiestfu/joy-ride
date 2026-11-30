import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { toString } from 'mdast-util-to-string';
import markdown from './api.md?raw';

export type DocumentationHeading = { id: string; title: string; depth: number; line: number };
export type DocumentationChapter = {
  id: string;
  title: string;
  markdown: string;
  headings: readonly DocumentationHeading[];
};

/** The same Markdown AST supplies the rendered chapter boundaries and nested navigation. */
export function documentationChapters(source: string): readonly DocumentationChapter[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source);
  const counts = new Map<string, number>();
  const headings = tree.children.filter((node) => node.type === 'heading');
  const indexed = headings.map((node) => {
    const title = toString(node);
    const slug =
      title
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '') || 'section';
    const count = counts.get(slug) ?? 0;
    counts.set(slug, count + 1);
    return { node, id: `jr-doc-${slug}${count ? `-${count + 1}` : ''}`, title };
  });
  const chapters = indexed.filter(({ node }) => node.depth === 2);
  return chapters.map((chapter, index) => {
    const start = chapter.node.position!.start.offset!;
    const end = chapters[index + 1]?.node.position!.start.offset ?? source.length;
    const line = chapter.node.position!.start.line;
    return Object.freeze({
      id: chapter.id,
      title: chapter.title,
      markdown: source.slice(start, end).trimEnd(),
      headings: Object.freeze(
        indexed
          .filter(
            ({ node }) =>
              node.position!.start.offset! >= start && node.position!.start.offset! < end,
          )
          .map(({ node, id, title }) =>
            Object.freeze({
              id,
              title,
              depth: node.depth,
              line: node.position!.start.line - line + 1,
            }),
          ),
      ),
    });
  });
}

export const apiChapters = documentationChapters(markdown);
export const apiMarkdown = markdown;
export type DocumentationLocation = { chapter: string; anchor: string };

export type DocumentationSearchResult = DocumentationLocation & {
  title: string;
  chapterTitle: string;
  excerpt: string;
};

const searchEntries = apiChapters.flatMap((chapter) => {
  const lines = chapter.markdown.split('\n');
  return chapter.headings.map((heading, index) => {
    const next = chapter.headings[index + 1];
    const body = lines
      .slice(heading.line, next ? next.line - 1 : undefined)
      .join(' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[`*_#|>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { chapter, heading, body, haystack: `${heading.title} ${body}`.toLowerCase() };
  });
});

export function searchDocumentation(query: string): readonly DocumentationSearchResult[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return searchEntries
    .filter((entry) => terms.every((term) => entry.haystack.includes(term)))
    .map((entry) => {
      const title = entry.heading.title.toLowerCase();
      const score = terms.reduce((sum, term) => sum + (title.includes(term) ? 2 : 0), 0);
      const first = terms.every((term) => title.includes(term))
        ? 0
        : entry.body.toLowerCase().indexOf(terms[0]);
      const near = Math.max(0, first - 28);
      const nextWord = near ? entry.body.indexOf(' ', near) : 0;
      const start = nextWord < 0 ? near : nextWord ? nextWord + 1 : 0;
      const excerpt = entry.body.slice(start, start + 110).trim();
      return {
        score,
        chapter: entry.chapter.id,
        anchor: entry.heading.id,
        title: entry.heading.title,
        chapterTitle: entry.chapter.title,
        excerpt: `${start ? '…' : ''}${excerpt}${start + 110 < entry.body.length ? '…' : ''}`,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(({ score: _score, ...result }) => result);
}
