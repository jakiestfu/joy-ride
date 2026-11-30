type Point = { x: number; y: number };

type ClipLayer = {
  contains: (point: Point) => boolean;
  signature: string;
  path: () => { outline: Path2D; rule: CanvasFillRule } | null;
};

type VisibleFill = ClipLayer & {
  rasterize: (
    element: SVGGeometryElement,
    target: {
      width: number;
      height: number;
      transform: [number, number, number, number, number, number];
    },
  ) => Uint8Array | null;
};

function geometryPath(element: SVGGeometryElement): Path2D | null {
  const tag = element.tagName.toLowerCase();
  if (tag === 'path') {
    const data = element.getAttribute('d');
    return data ? new Path2D(data) : null;
  }
  const box = element.getBBox();
  if (!box.width || !box.height) return null;
  const path = new Path2D();
  if (tag === 'rect') {
    const rect = element as SVGRectElement;
    const rx = Math.min(box.width / 2, rect.rx.baseVal.value || rect.ry.baseVal.value);
    const ry = Math.min(box.height / 2, rect.ry.baseVal.value || rect.rx.baseVal.value);
    if (rx && ry) path.roundRect(box.x, box.y, box.width, box.height, [{ x: rx, y: ry }]);
    else path.rect(box.x, box.y, box.width, box.height);
  } else if (tag === 'circle' || tag === 'ellipse') {
    path.ellipse(
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.width / 2,
      box.height / 2,
      0,
      0,
      Math.PI * 2,
    );
  } else if (tag === 'polygon' || tag === 'polyline') {
    const points = (element as SVGPolygonElement).points;
    if (!points.numberOfItems) return null;
    const first = points.getItem(0);
    path.moveTo(first.x, first.y);
    for (let index = 1; index < points.numberOfItems; index++) {
      const point = points.getItem(index);
      path.lineTo(point.x, point.y);
    }
    path.closePath();
  } else return null;
  return path;
}

function rasterizeVisibleFill(
  element: SVGGeometryElement,
  layers: ClipLayer[],
  target: {
    width: number;
    height: number;
    transform: [number, number, number, number, number, number];
  },
) {
  if (typeof Path2D === 'undefined' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const geometry = geometryPath(element);
  const matrix = element.getScreenCTM();
  if (!context || !geometry || !matrix) return null;
  context.setTransform(...target.transform);
  for (const layer of layers) {
    const clip = layer.path();
    if (!clip) return null;
    context.clip(clip.outline, clip.rule);
  }
  const outline = new Path2D();
  outline.addPath(geometry, domMatrix(matrix));
  context.fill(outline, getComputedStyle(element).fillRule as CanvasFillRule);
  const rgba = context.getImageData(0, 0, target.width, target.height).data;
  const alpha = new Uint8Array(target.width * target.height);
  for (let index = 0; index < alpha.length; index++) alpha[index] = rgba[index * 4 + 3];
  return alpha;
}

const localPoint = (matrix: DOMMatrix, point: Point): Point => ({
  x: matrix.a * point.x + matrix.c * point.y + matrix.e,
  y: matrix.b * point.x + matrix.d * point.y + matrix.f,
});
const domMatrix = (matrix: DOMMatrix) =>
  new DOMMatrix([matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f]);

const clipId = (value: string) => /^url\(\s*["']?#([^"')]+)["']?\s*\)$/.exec(value.trim())?.[1];

function clipLayer(owner: Element, value: string): ClipLayer | null {
  const id = clipId(value);
  const svg = (owner as SVGElement).ownerSVGElement;
  const clip = id && [...(svg?.querySelectorAll('clipPath') ?? [])].find((node) => node.id === id);
  if (!clip) return null;
  const units = clip.getAttribute('clipPathUnits') ?? 'userSpaceOnUse';
  if (units !== 'userSpaceOnUse' && units !== 'objectBoundingBox') return null;
  const ownerMatrix = (owner as SVGGraphicsElement).getScreenCTM?.();
  if (!ownerMatrix) return null;
  const ownerInverse = ownerMatrix.inverse();
  const box = units === 'objectBoundingBox' ? (owner as SVGGraphicsElement).getBBox?.() : null;
  if (units === 'objectBoundingBox' && (!box || !box.width || !box.height)) return null;
  const shapes: { element: SVGGeometryElement; fromOwner: DOMMatrix; rule: CanvasFillRule }[] = [];
  for (const node of clip.querySelectorAll('*')) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'g') continue;
    if (!['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline'].includes(tag)) return null;
    if (
      typeof (node as SVGGeometryElement).isPointInFill !== 'function' ||
      typeof (node as SVGGraphicsElement).getScreenCTM !== 'function'
    )
      return null;
    const style = getComputedStyle(node);
    if (style.clipPath !== 'none' && style.clipPath) return null;
    if (style.maskImage !== 'none' && style.maskImage) return null;
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const matrix = (node as SVGGraphicsElement).getScreenCTM();
    if (!matrix) return null;
    shapes.push({
      element: node as SVGGeometryElement,
      fromOwner: matrix.inverse().multiply(ownerMatrix),
      rule: (style.clipRule || 'nonzero') as CanvasFillRule,
    });
  }
  if (!shapes.length) return null;
  return {
    signature: JSON.stringify([
      clip.outerHTML,
      shapes.map(({ fromOwner, rule }) => [
        rule,
        ...[fromOwner.a, fromOwner.b, fromOwner.c, fromOwner.d, fromOwner.e, fromOwner.f].map(
          (value) => Math.round(value * 1000) / 1000,
        ),
      ]),
    ]),
    path() {
      const rule = shapes[0].rule;
      if (shapes.some((shape) => shape.rule !== rule)) return null;
      const outline = new Path2D();
      const boxMatrix =
        units === 'objectBoundingBox' && box
          ? new DOMMatrix([box.width, 0, 0, box.height, box.x, box.y])
          : new DOMMatrix();
      for (const shape of shapes) {
        const path = geometryPath(shape.element);
        if (!path) return null;
        outline.addPath(
          path,
          domMatrix(ownerMatrix).multiply(boxMatrix).multiply(domMatrix(shape.fromOwner).inverse()),
        );
      }
      return { outline, rule };
    },
    contains(point) {
      const local = localPoint(ownerInverse, point);
      const clipped =
        units === 'objectBoundingBox' && box
          ? { x: (local.x - box.x) / box.width, y: (local.y - box.y) / box.height }
          : local;
      return shapes.some(({ element, fromOwner }) =>
        element.isPointInFill(localPoint(fromOwner, clipped)),
      );
    },
  };
}

/** Capture supported SVG clipping once per geometry measurement; leave unknown masks untouched. */
export function svgVisibleFill(element: SVGGeometryElement): VisibleFill | null {
  const clips: ClipLayer[] = [];
  for (let owner: Element | null = element; owner; owner = owner.parentElement) {
    const style = getComputedStyle(owner);
    if (style.maskImage && style.maskImage !== 'none') return null;
    const clip = style.clipPath;
    if (clip && clip !== 'none') {
      const layer = clipLayer(owner, clip);
      if (!layer) return null;
      clips.push(layer);
    }
    if (owner === element.ownerSVGElement) break;
  }
  return {
    signature: clips.map((clip) => clip.signature).join('|'),
    path: () => null,
    contains: (point) => clips.every((clip) => clip.contains(point)),
    rasterize: (element, target) => rasterizeVisibleFill(element, clips, target),
  };
}
