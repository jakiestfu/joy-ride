import { createElement, type ComponentPropsWithRef, type CSSProperties } from 'react';
import './SiteTexture.css';

type SiteTextureKind = 'grid' | 'asphalt';
type Tag = keyof HTMLElementTagNameMap;
export type SiteTextureProps<T extends Tag = 'div'> = {
  as?: T;
  texture?: SiteTextureKind;
  tone?: 'auto' | 'light' | 'dark';
  gridSize?: number;
} & Omit<ComponentPropsWithRef<NoInfer<T>>, 'as' | 'texture' | 'tone' | 'gridSize'>;

export function SiteTexture<T extends Tag = 'div'>({
  as,
  texture = 'grid',
  tone = 'auto',
  gridSize = 28,
  className = '',
  style,
  ...props
}: SiteTextureProps<T>) {
  return createElement(as ?? 'div', {
    ...props,
    className: `site-texture ${className}`.trim(),
    'data-site-texture': texture,
    'data-site-tone': tone,
    style: { '--site-grid-size': `${gridSize}px`, ...style } as CSSProperties,
  });
}
