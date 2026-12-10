import { test, expect, vi } from 'vitest';
import { Window } from 'happy-dom';
import {
  restoreArtwork,
  restoreCapturedArtwork,
} from '../packages/engine/src/physics/artwork/artwork-discovery.ts';

test('artwork retakes restore source text, grapheme ranges, and graphics repeatedly', () => {
  const window = new Window();
  const document = window.document;
  vi.stubGlobal('document', document);
  vi.stubGlobal('Text', window.Text);
  try {
    const parent = document.createElement('div');
    document.body.append(parent);
    const wrapper = document.createElement('span');
    const original = document.createTextNode('A 👩‍🚀 B');
    parent.append(wrapper);
    wrapper.append(original);
    const glyphs = [
      ...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(original.data),
    ]
      .filter(({ segment }) => !/^\s+$/.test(segment))
      .map(({ segment, index }) => {
        const range = document.createRange();
        range.setStart(original, index);
        range.setEnd(original, index + segment.length);
        return { range };
      });
    const run = { wrapper, original, source: original.data, glyphs };
    for (let take = 0; take < 3; take++) {
      restoreArtwork(run);
      expect(wrapper.childNodes.length).toBe(0);
      restoreCapturedArtwork(run);
      expect(parent.textContent).toBe('A 👩‍🚀 B');
      expect(wrapper.firstChild).toBe(original);
      expect(glyphs.map(({ range }) => range.toString())).toEqual(['A', '👩‍🚀', 'B']);
    }
    const graphic = document.createElement('img');
    wrapper.replaceChildren(graphic);
    const range = document.createRange();
    range.selectNode(graphic);
    const artwork = {
      wrapper,
      original: graphic,
      graphic,
      graphicOpacity: '',
      glyphs: [{ range }],
    };
    restoreArtwork(artwork);
    restoreCapturedArtwork(artwork);
    expect(wrapper.firstChild).toBe(graphic);
    expect(graphic.style.opacity).toBe('0');
    expect(artwork.glyphs[0].range.startContainer).toBe(wrapper);
  } finally {
    vi.unstubAllGlobals();
    window.happyDOM.abort();
  }
});
