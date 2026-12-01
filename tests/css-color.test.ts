import { describe, expect, test, vi } from 'vitest';
import {
  resolveCssColor,
  cssColorAppearance,
} from '../packages/engine/src/rendering/scene/css-color';
import { autoPaintColor } from '../packages/engine/src/physics/paint/auto-paint';

describe('absolute CSS colors without a browser', () => {
  test.each([
    ['#f00', 'rgb(255 0 0)'],
    ['#112233', 'rgb(17 34 51)'],
    ['RebeccaPurple', 'rgb(102 51 153)'],
    ['rgb(100% 0% 0%)', 'rgb(255 0 0)'],
    ['rgba(255, 0, 0, .25)', 'rgb(255 0 0)'],
    ['hsl(120 100% 50%)', 'rgb(0 255 0)'],
    ['hsl(.5turn 100% 50%)', 'rgb(0 255 255)'],
    ['hwb(240 0% 0%)', 'rgb(0 0 255)'],
    ['lab(100% 0 0)', 'rgb(255 255 255)'],
    ['lch(100% 0 120)', 'rgb(255 255 255)'],
    ['oklab(1 0 0)', 'rgb(255 255 255)'],
    ['oklch(0 0 0)', 'rgb(0 0 0)'],
    ['color(srgb .5 .5 .5)', 'rgb(128 128 128)'],
    ['color(srgb-linear 1 0 0)', 'rgb(255 0 0)'],
    ['color(display-p3 1 0 0)', 'rgb(255 0 0)'],
    ['color(a98-rgb 1 1 1)', 'rgb(255 255 255)'],
    ['color(prophoto-rgb 1 1 1)', 'rgb(255 255 255)'],
    ['color(rec2020 1 1 1)', 'rgb(255 255 255)'],
    ['color(xyz-d50 0 0 0)', 'rgb(0 0 0)'],
    ['color(xyz-d65 0 0 0)', 'rgb(0 0 0)'],
    ['color(xyz 0 0 0)', 'rgb(0 0 0)'],
    ['rgb(300 -20 0)', 'rgb(255 0 0)'],
    ['rgb(none 0 0)', 'rgb(0 0 0)'],
  ])('resolves %s', (input, expected) => {
    const createElement = vi.fn(() => {
      throw new Error('Color parsing must not use Canvas');
    });
    vi.stubGlobal('document', { createElement });
    expect(resolveCssColor(input)?.color).toBe(expected);
    expect(createElement).not.toHaveBeenCalled();
  });

  test.each([
    ['#f008', 136 / 255],
    ['#ff000080', 128 / 255],
    ['rgb(10 20 30 / 35%)', 0.35],
    ['hsl(0 100% 50% / .4)', 0.4],
    ['oklch(60% .1 30 / 25%)', 0.25],
    ['color(display-p3 1 0 0 / .3)', 0.3],
    ['rgba(255,0,0,2)', 1],
    ['rgb(10 20 30 / -1)', 0],
  ])('preserves unpremultiplied alpha for %s', (input, alpha) => {
    expect(resolveCssColor(input)?.alpha).toBeCloseTo(alpha, 10);
  });

  test.each([
    '',
    'transparent',
    'TRANSPARENT',
    'inherit',
    'currentColor',
    'var(--red)',
    'not-a-color',
    '#12',
    'rgb(1 2)',
    'rgb(1 2 3) junk',
    'rgb(1e309 0 0)',
  ])('rejects unresolved/invalid %s', (input) => {
    expect(resolveCssColor(input)).toBeNull();
  });

  test('shares immutable cached results and bounds the cache', () => {
    const original = resolveCssColor('rgb(1 2 3)');
    expect(resolveCssColor(' RGB(1 2 3) ')).toBe(original);
    expect(Object.isFrozen(original)).toBe(true);
    for (let i = 0; i < 300; i++) resolveCssColor(`rgb(30 40 ${i / 10})`);
    expect(resolveCssColor('rgb(1 2 3)')).not.toBe(original);
  });
});

describe('perceptual automatic paint eligibility', () => {
  test.each([0, 60, 120, 180, 240, 300])('uses comparable chroma at hue %s', (hue) => {
    expect(autoPaintColor(`oklch(65% .1 ${hue})`)).toBe(true);
    expect(autoPaintColor(`oklch(65% .015 ${hue})`)).toBe(false);
  });
  test.each([
    'yellow',
    'blue',
    'red',
    'rebeccapurple',
    'hsl(140 80% 40%)',
    'color(display-p3 1 0 .2)',
  ])('recognizes colored pigment: %s', (input) => {
    expect(autoPaintColor(input)).toBe(true);
  });
  test.each([
    'white',
    'black',
    '#e5f3ff',
    '#03020b',
    'oklch(15% .07 30)',
    'oklch(65% .1 30 / .64)',
  ])('leaves neutral, faint, dark or translucent UI alone: %s', (input) => {
    expect(autoPaintColor(input)).toBe(false);
  });
  test('classifies equivalent CSS encodings consistently', () => {
    const hex = cssColorAppearance('#ff0000')!;
    const hsl = cssColorAppearance('hsl(0 100% 50%)')!;
    expect(hsl).toEqual(hex);
    expect(cssColorAppearance('color(display-p3 1 0 0)')).toEqual(hex);
  });
});
