import type { PickupPulse } from '../../vehicle/pickup-effect';
import { createGpuProgram, deleteGpuProgram, setGpuUniforms } from '../gpu/webgl-resources';
import { recordDriveCount } from '../performance';
import { pickupFragment, pickupVertex } from './pickup-shaders';

type Material = {
  source: CanvasImageSource;
  revision: string;
  width: number;
  height: number;
  texture: WebGLTexture;
  bloomTexture: WebGLTexture;
};

/** One car-sized WebGL2 pass, cached sprite uploads, three pulses, no idle submissions. */
export class VehiclePickupLayer {
  private readonly canvas = document.createElement('canvas');
  private readonly capture = document.createElement('canvas');
  private readonly bloomCapture = document.createElement('canvas');
  private materials = new Map<object, Material>();
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private initialized = false;
  private disposed = false;
  private failedSources = new WeakSet<object>();
  private size = new Float32Array(4);
  private directions = new Float32Array(12);
  private colors = new Float32Array(12);
  private contacts = new Float32Array(12);
  private readonly padding = 64;
  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.materials.clear();
    this.program = null;
  };
  private readonly onRestored = () => {
    if (!this.disposed && this.gl)
      this.program = createGpuProgram(this.gl, pickupVertex, pickupFragment, 'Pickup refraction');
  };

  private initialize() {
    this.initialized = true;
    this.gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!this.gl) return;
    try {
      this.program = createGpuProgram(this.gl, pickupVertex, pickupFragment, 'Pickup refraction');
    } catch {
      this.gl = null;
      return;
    }
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  private destroyMaterial(material: Material) {
    this.gl?.deleteTexture(material.texture);
    this.gl?.deleteTexture(material.bloomTexture);
  }
  private clearMaterials() {
    for (const material of this.materials.values()) this.destroyMaterial(material);
    this.materials.clear();
  }

  draw(
    context: CanvasRenderingContext2D,
    key: object,
    source: CanvasImageSource,
    crop: { x: number; y: number; width: number; height: number },
    revision: string,
    length: number,
    width: number,
    pulses: readonly PickupPulse[],
    lengthM = 4.5,
  ): boolean {
    if (!pulses.length || this.disposed || this.failedSources.has(source)) return false;
    if (!this.initialized) this.initialize();
    if (!this.gl || !this.program) return false;
    const w = Math.max(16, Math.round((272 * length) / Math.max(length, width)));
    const h = Math.max(16, Math.round((272 * width) / Math.max(length, width)));
    let material = this.materials.get(key);
    if (
      material &&
      (material.source !== source ||
        material.revision !== revision ||
        material.width !== w ||
        material.height !== h)
    ) {
      this.destroyMaterial(material);
      this.materials.delete(key);
      material = undefined;
    }
    if (!material) {
      // Bound GPU memory even after vehicles are removed or replaced.
      if (this.materials.size >= 8) {
        const oldest = this.materials.keys().next().value!;
        this.destroyMaterial(this.materials.get(oldest)!);
        this.materials.delete(oldest);
      }
      this.capture.width = w + this.padding * 2;
      this.capture.height = h + this.padding * 2;
      const capture = this.capture.getContext('2d');
      if (!capture) return false;
      capture.drawImage(
        source,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        this.padding,
        this.padding,
        w,
        h,
      );
      // Bake a Gaussian alpha field only when the sprite changes, never per frame.
      this.bloomCapture.width = this.capture.width;
      this.bloomCapture.height = this.capture.height;
      const bloom = this.bloomCapture.getContext('2d');
      if (!bloom) return false;
      if (typeof bloom.filter === 'string') {
        bloom.filter = 'blur(8px)';
        bloom.drawImage(this.capture, 0, 0);
      } else {
        // WebKit without Canvas filters can bake the same soft coverage as a shadow.
        const offset = this.bloomCapture.width * 2;
        bloom.shadowColor = '#ffffff';
        bloom.shadowBlur = 16;
        bloom.shadowOffsetX = offset;
        bloom.drawImage(this.capture, -offset, 0);
      }
      try {
        material = this.upload(source, revision, w, h);
      } catch {
        this.failedSources.add(source);
        return false;
      }
      this.materials.set(key, material);
      recordDriveCount('pickup sprite uploads');
    }
    const totalW = w + this.padding * 2,
      totalH = h + this.padding * 2;
    if (this.canvas.width !== totalW || this.canvas.height !== totalH) {
      this.canvas.width = totalW;
      this.canvas.height = totalH;
    }
    this.size.set([w, h, this.padding, Math.min(3, pulses.length)]);
    for (let i = 0; i < Math.min(3, pulses.length); i++) {
      const pulse = pulses[i];
      this.directions.set(
        [Math.cos(pulse.angle), -Math.sin(pulse.angle), pulse.age / pulse.duration, pulse.strength],
        i * 4,
      );
      this.colors.set([...pulse.color, pulse.variation], i * 4);
      this.contacts.set(
        [
          pulse.origin?.x ?? 0,
          -(pulse.origin?.y ?? 0),
          pulse.origin ? 1 : 0,
          (pulse.velocity * pulse.duration) / lengthM,
        ],
        i * 4,
      );
    }
    const gl = this.gl;
    gl.viewport(0, 0, totalW, totalH);
    gl.useProgram(this.program);
    setGpuUniforms(this.program, {
      sprite: material.texture,
      bloom: material.bloomTexture,
      size: this.size,
      directionTime: this.directions,
      tint: this.colors,
      contact: this.contacts,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const padX = (this.padding * length) / w,
      padY = (this.padding * width) / h;
    context.drawImage(
      this.canvas,
      -length / 2 - padX,
      -width / 2 - padY,
      length + padX * 2,
      width + padY * 2,
    );
    recordDriveCount('pickup shader passes');
    recordDriveCount('composited megapixels', (totalW * totalH) / 1e6);
    return true;
  }

  private upload(
    source: CanvasImageSource,
    revision: string,
    width: number,
    height: number,
  ): Material {
    const gl = this.gl!;
    const textures: WebGLTexture[] = [];
    try {
      for (const canvas of [this.capture, this.bloomCapture]) {
        const texture = gl.createTexture();
        if (!texture) throw new Error('Unable to allocate pickup material');
        textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      }
      const [texture, bloomTexture] = textures;
      return { source, revision, width, height, texture, bloomTexture };
    } catch (error) {
      for (const texture of textures) gl.deleteTexture(texture);
      throw error;
    }
  }

  reset() {
    this.clearMaterials();
  }
  dispose() {
    this.disposed = true;
    this.clearMaterials();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    if (this.gl && this.program) deleteGpuProgram(this.gl, this.program);
    this.gl = null;
    this.program = null;
  }
}
