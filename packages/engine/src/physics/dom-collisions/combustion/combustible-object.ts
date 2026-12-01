import type { Vec2 } from '../../../vehicle/simulation';
import { Burnable } from '../../combustion/combustible';
import type { CombustibleMask } from '../../combustion/combustible-mask';
import type { Rect } from '../../artwork/artwork-types';

export class CombustibleObject extends Burnable {
  alpha: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  ownedOpacity?: string;

  constructor(
    public element: HTMLElement,
    public rect: Rect,
    maxHealth: number,
    public points: number,
    public origin: Vec2,
    mask: CombustibleMask,
    public originalOpacity = element.style.opacity,
  ) {
    super(maxHealth);
    this.alpha = mask.alpha;
    this.pixelWidth = mask.pixelWidth;
    this.pixelHeight = mask.pixelHeight;
  }
}
