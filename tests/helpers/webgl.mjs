// Instrumented WebGL calls for resource ownership tests; TWGL itself is not mocked.
export function webgl({ fail, uniforms = [], attributes = [] } = {}) {
  const calls = [];
  const live = new Set();
  const state = new Map();
  const resource = (kind) => {
    if (fail === kind) return null;
    const value = { kind };
    live.add(value);
    return value;
  };
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const gl = {
    calls,
    live,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ACTIVE_UNIFORMS: 0x8b86,
    ACTIVE_ATTRIBUTES: 0x8b89,
    FLOAT: 0x1406,
    RGBA: 0x1908,
    RGBA8: 0x8058,
    RGBA16F: 0x881a,
    RGBA32F: 0x8814,
    HALF_FLOAT: 0x140b,
    UNSIGNED_BYTE: 0x1401,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    TEXTURE_2D: 0x0de1,
    TEXTURE_BINDING_2D: 0x8069,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    CLAMP_TO_EDGE: 0x812f,
    NEAREST: 0x2600,
    LINEAR: 0x2601,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    READ_FRAMEBUFFER: 0x8ca8,
    DRAW_FRAMEBUFFER: 0x8ca9,
    READ_FRAMEBUFFER_BINDING: 0x8caa,
    DRAW_FRAMEBUFFER_BINDING: 0x8ca6,
    COLOR_BUFFER_BIT: 0x4000,
    NO_ERROR: 0,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    createShader(type) {
      return Object.assign(resource('shader'), { type });
    },
    shaderSource(shader, source) {
      shader.source = source;
    },
    compileShader: record('compileShader'),
    getShaderParameter() {
      return fail !== 'compile';
    },
    getShaderInfoLog() {
      return 'test shader error';
    },
    getShaderSource(shader) {
      return shader.source;
    },
    deleteShader(shader) {
      live.delete(shader);
    },
    createProgram() {
      return Object.assign(resource('program'), { shaders: [] });
    },
    attachShader(program, shader) {
      program.shaders.push(shader);
    },
    linkProgram: record('linkProgram'),
    getProgramParameter(_program, name) {
      if (name === gl.LINK_STATUS) return fail !== 'link' && fail !== 'compile';
      if (name === gl.ACTIVE_UNIFORMS) return uniforms.length;
      if (name === gl.ACTIVE_ATTRIBUTES) return attributes.length;
      return 0;
    },
    getProgramInfoLog() {
      return 'test link error';
    },
    getAttachedShaders(program) {
      return program.shaders;
    },
    getActiveUniform(_program, index) {
      if (fail === 'reflection') throw new Error('test reflection error');
      return { size: 1, ...uniforms[index] };
    },
    getActiveAttrib(_program, index) {
      return { size: 1, ...attributes[index] };
    },
    getUniformLocation(_program, name) {
      calls.push(['uniformLocation', name]);
      return name;
    },
    getAttribLocation(_program, name) {
      calls.push(['attributeLocation', name]);
      return attributes.findIndex((a) => a.name === name);
    },
    deleteProgram(program) {
      live.delete(program);
    },
    createBuffer() {
      return resource('buffer');
    },
    deleteBuffer(buffer) {
      live.delete(buffer);
    },
    bindBuffer: record('bindBuffer'),
    bufferData: record('bufferData'),
    enableVertexAttribArray: record('enableVertexAttribArray'),
    vertexAttribPointer: record('vertexAttribPointer'),
    vertexAttribDivisor: record('vertexAttribDivisor'),
    createTexture() {
      return resource('texture');
    },
    deleteTexture(texture) {
      live.delete(texture);
    },
    bindTexture(target, texture) {
      state.set(gl.TEXTURE_BINDING_2D, texture);
      calls.push(['bindTexture', target, texture]);
    },
    texImage2D: record('texImage2D'),
    texParameteri: record('texParameteri'),
    createFramebuffer() {
      return resource('framebuffer');
    },
    deleteFramebuffer(framebuffer) {
      live.delete(framebuffer);
    },
    bindFramebuffer(target, framebuffer) {
      if (target !== gl.READ_FRAMEBUFFER) state.set(gl.DRAW_FRAMEBUFFER_BINDING, framebuffer);
      if (target !== gl.DRAW_FRAMEBUFFER) state.set(gl.READ_FRAMEBUFFER_BINDING, framebuffer);
      calls.push(['bindFramebuffer', target, framebuffer]);
    },
    framebufferTexture2D: record('framebufferTexture2D'),
    checkFramebufferStatus() {
      return fail === 'incomplete' ? 0 : gl.FRAMEBUFFER_COMPLETE;
    },
    getParameter(name) {
      return state.get(name) ?? null;
    },
    getError() {
      return gl.NO_ERROR;
    },
    blitFramebuffer: record('blitFramebuffer'),
    viewport: record('viewport'),
    useProgram: record('useProgram'),
    clearColor: record('clearColor'),
    clear: record('clear'),
  };
  for (const name of [
    'uniform1f',
    'uniform1fv',
    'uniform1i',
    'uniform2f',
    'uniform2fv',
    'uniform3f',
    'uniform3fv',
    'uniform4f',
    'uniform4fv',
  ])
    gl[name] = record(name);
  return gl;
}
