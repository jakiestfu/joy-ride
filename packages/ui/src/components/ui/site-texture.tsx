import { createElement, type ComponentPropsWithRef, type CSSProperties } from 'react';
import { cn } from 'cn';

type Tag = keyof HTMLElementTagNameMap;
export type SiteTextureProps<T extends Tag = 'div'> = {
  as?: T;
  texture?: 'grid' | 'asphalt';
  tone?: 'auto' | 'light' | 'dark';
  gridSize?: number;
} & Omit<ComponentPropsWithRef<NoInfer<T>>, 'as' | 'texture' | 'tone' | 'gridSize'>;

const asphalt =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='128' height='128'%3E%3Cfilter id='n' x='0' y='0' width='100%25' height='100%25'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncA type='linear' slope='.18'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** A themed CSS surface that preserves the host element's native behavior. */
export const SiteTexture = <T extends Tag = 'div'>({
  as,
  texture = 'grid',
  tone = 'auto',
  gridSize = 28,
  className,
  style,
  ...props
}: SiteTextureProps<T>) =>
  createElement(as ?? 'div', {
    ...props,
    className: cn(
      'bg-background text-foreground bg-repeat',
      texture === 'grid'
        ? '[--site-grid-line:color-mix(in_oklab,var(--border)_65%,transparent)] bg-[linear-gradient(to_right,var(--site-grid-line)_1px,transparent_1px),linear-gradient(to_bottom,var(--site-grid-line)_1px,transparent_1px)] [background-size:var(--site-grid-size)_var(--site-grid-size)]'
        : 'bg-[color:color-mix(in_oklab,var(--background)_88%,var(--foreground))] [background-size:128px_128px]',
      tone === 'light' &&
        'scheme-light [--background:oklch(1_0_0)] [--foreground:oklch(0.145_0_0)] [--border:oklch(0.922_0_0)]',
      tone === 'dark' &&
        'scheme-dark [--background:oklch(0.145_0_0)] [--foreground:oklch(0.985_0_0)] [--border:oklch(0.35_0_0)]',
      className,
    ),
    'data-site-texture': texture,
    'data-site-tone': tone,
    style: {
      '--site-grid-size': `${gridSize}px`,
      ...(texture === 'asphalt' ? { backgroundImage: asphalt } : {}),
      ...style,
    } as CSSProperties,
  });
