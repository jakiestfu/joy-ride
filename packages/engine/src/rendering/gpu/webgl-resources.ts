import {
  createProgramFromSources,
  createProgramInfoFromProgram,
  createBufferFromTypedArray,
  setBuffersAndAttributes,
  setUniforms,
  setEmptyTexture,
  setTextureParameters,
  bindFramebufferInfo,
  type ProgramInfo,
  type AttribInfo,
} from 'twgl.js';

// Keep raw handles in the existing owners/checkpoints; reflection belongs to that handle.
const programs = new WeakMap<WebGLProgram, ProgramInfo>();
export function createGpuProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  label: string,
) {
  const errors: string[] = [];
  const program = createProgramFromSources(gl, [vertex, fragment], {
    errorCallback: (message) => errors.push(message),
  });
  if (!program)
    throw new Error(`${label} shader: ${errors.join('\n') || 'Unable to link program'}`);
  const shaders = gl.getAttachedShaders(program) ?? [];
  try {
    programs.set(program, createProgramInfoFromProgram(gl, program));
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    // TWGL owns compilation; the effect owns the linked program, not its temporary shaders.
    for (const shader of shaders) gl.deleteShader(shader);
  }
}
function info(program: WebGLProgram) {
  const result = programs.get(program);
  if (!result) throw new Error('GPU program is not initialized or has been disposed');
  return result;
}
export function gpuUniformLocation(program: WebGLProgram, name: string) {
  return info(program).uniformLocations[name.replace(/\[0\]$/, '')] ?? null;
}
export function gpuAttributeLocation(program: WebGLProgram, name: string) {
  return info(program).attribLocations[name] ?? -1;
}
export function setGpuUniforms(program: WebGLProgram, values: Record<string, unknown>) {
  setUniforms(info(program), values);
}
export function bindGpuAttributes(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  attribs: Record<string, AttribInfo>,
) {
  setBuffersAndAttributes(gl, info(program), { attribs, numElements: 0 });
}
export function createGpuBuffer(
  gl: WebGL2RenderingContext,
  data: Float32Array,
  usage = gl.STATIC_DRAW,
) {
  const buffer = createBufferFromTypedArray(gl, data, gl.ARRAY_BUFFER, usage);
  if (!buffer) throw new Error('Unable to allocate GPU vertex buffer');
  return buffer;
}
export function deleteGpuProgram(gl: WebGL2RenderingContext, program: WebGLProgram) {
  programs.delete(program);
  gl.deleteProgram(program);
}

export type GpuSurface = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
/** One explicitly owned color attachment. Formats and filtering remain the solver's decision. */
export function createGpuSurface(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number,
  type: number,
  filter: number,
  label: string,
): GpuSurface {
  const texture = gl.createTexture(),
    framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    throw new Error(`Unable to allocate ${label}`);
  }
  try {
    setEmptyTexture(gl, texture, { width, height, internalFormat, format: gl.RGBA, type });
    setTextureParameters(gl, texture, { minMag: filter, wrap: gl.CLAMP_TO_EDGE });
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error(`${label} framebuffer is incomplete`);
    return { texture, framebuffer };
  } catch (error) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    throw error;
  }
}
export function bindGpuSurface(
  gl: WebGL2RenderingContext,
  target: GpuSurface | null,
  width: number,
  height: number,
) {
  bindFramebufferInfo(
    gl,
    target
      ? {
          framebuffer: target.framebuffer,
          attachments: [target.texture],
          width,
          height,
        }
      : null,
  );
}
