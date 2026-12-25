import { STRIDE, type Geo } from "./geo";
import { GROUND_FS, GROUND_VS, MODEL_FS, MODEL_VS, SHADOW_FS, SHADOW_VS } from "./shaders";

/** The small WebGL2 layer under the harvest game's 3D farm: matrices, models drawn many times at once, shadows. */
export type Mat4 = Float32Array;
export const IDENTITY: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3];
  return o;
}
export function perspective(fov: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fov / 2), o = new Float32Array(16);
  o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far);
  return o;
}
export function ortho(half: number, near: number, far: number): Mat4 {
  const o = new Float32Array(16);
  o[0] = 1 / half; o[5] = 1 / half; o[10] = -2 / (far - near); o[14] = -(far + near) / (far - near); o[15] = 1;
  return o;
}
export function lookAt(e: number[], t: number[]): Mat4 {
  let z = [e[0] - t[0], e[1] - t[1], e[2] - t[2]]; let l = Math.hypot(...z); z = z.map((v) => v / l);
  let x = [z[2], 0, -z[0]]; l = Math.hypot(...x) || 1; x = x.map((v) => v / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const d = (a: number[]) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
}
/** Place, then yaw (+x towards +z), then turn about the model's own z axis. */
export function pose(x: number, y: number, z: number, yaw = 0, roll = 0): Mat4 {
  const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(roll), b = Math.sin(roll);
  return new Float32Array([c * a, b, s * a, 0, -c * b, a, -s * b, 0, -s, 0, c, 0, x, y, z, 1]);
}

type Program = { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
const COPY = 12; // floats per copy: place + yaw, size + sway, tint + strength
export type Copy = { x: number; y?: number; z: number; yaw?: number; size?: number; tall?: number; sway?: number; tint?: readonly number[]; mix?: number };

/** One model on the graphics card, with a list of the copies to draw. */
export class Mesh {
  count = 0;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private list: Float32Array;
  private corners: number;
  private dirty = false;
  constructor(private gl: WebGL2RenderingContext, geo: Geo, room = 1, public casts = true) {
    this.corners = geo.data.length / STRIDE;
    this.list = new Float32Array(room * COPY);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.data), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 1, 9]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, STRIDE * 4, off * 4); });
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.list.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(4 + k); gl.vertexAttribPointer(4 + k, 4, gl.FLOAT, false, COPY * 4, k * 16); gl.vertexAttribDivisor(4 + k, 1); }
    gl.bindVertexArray(null);
  }
  clear() { this.count = 0; this.dirty = true; return this; }
  put(c: Copy) {
    const at = this.count * COPY;
    if (at >= this.list.length) return this;
    const s = c.size ?? 1, t = c.tint, l = this.list;
    l[at] = c.x; l[at + 1] = c.y ?? 0; l[at + 2] = c.z; l[at + 3] = c.yaw ?? 0;
    l[at + 4] = s; l[at + 5] = s * (c.tall ?? 1); l[at + 6] = s; l[at + 7] = c.sway ?? 0;
    l[at + 8] = t ? t[0] : 1; l[at + 9] = t ? t[1] : 1; l[at + 10] = t ? t[2] : 1; l[at + 11] = t ? c.mix ?? 1 : 0;
    this.count++; this.dirty = true;
    return this;
  }
  draw() {
    if (!this.count) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    if (this.dirty) { gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.list, 0, this.count * COPY); this.dirty = false; }
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.corners, this.count);
  }
}

export type Item = { mesh: Mesh; at?: Mat4; alpha?: number };
export type Look = {
  eye: number[]; target: number[]; fov: number; time: number;
  sun: number[]; sunCol: number[]; sky: number[]; bounce: number[]; haze: number[]; hazeAt: [number, number];
  push: number[]; yard: number[]; glow: number; shadowHalf: number;
};

export class Renderer {
  gl: WebGL2RenderingContext;
  view: Mat4 = IDENTITY;
  shadows = true;
  private model: Program; private depth: Program; private groundP: Program;
  private shadowTex: WebGLTexture; private shadowFbo: WebGLFramebuffer;
  private ground: { vao: WebGLVertexArrayObject; n: number } | null = null;
  private map: WebGLTexture | null = null;
  private mapBox: number[] = [0, 0, 1, 1];
  private size = 2048;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.model = this.program(MODEL_VS, MODEL_FS);
    this.depth = this.program(SHADOW_VS, SHADOW_FS);
    this.groundP = this.program(GROUND_VS, GROUND_FS);
    this.shadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.size, this.size);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shadowFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.shadows = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl, id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(id)}`);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return { id, at: (n) => { if (!seen.has(n)) seen.set(n, gl.getUniformLocation(id, n)); return seen.get(n)!; } };
  }

  /** The land: corners as position + normal, and the painted map of roads and paving. */
  setGround(data: Float32Array, map: HTMLCanvasElement, box: number[]) {
    const gl = this.gl, vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    this.ground = { vao, n: data.length / 6 };
    this.map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.mapBox = box;
  }

  render(items: Item[], k: Look) {
    const gl = this.gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const far = 3200;
    this.view = mul(perspective(k.fov, W / H, 20, far), lookAt(k.eye, k.target));
    // The shadow map follows the camera in whole-pixel steps, so shadow edges don't shimmer.
    const from = [k.target[0] + k.sun[0] * 900, k.sun[1] * 900, k.target[2] + k.sun[2] * 900];
    const light = mul(ortho(k.shadowHalf, 50, 2000), lookAt(from, [k.target[0], 0, k.target[2]]));
    const px = 2 / this.size;
    light[12] = Math.round(light[12] / px) * px; light[13] = Math.round(light[13] / px) * px;

    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    if (this.shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.size, this.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
      const p = this.depth;
      gl.useProgram(p.id);
      gl.uniformMatrix4fv(p.at("uLight"), false, light);
      gl.uniform1f(p.at("uTime"), k.time); gl.uniform3fv(p.at("uPush"), k.push);
      for (const it of items) if (it.mesh.casts && it.alpha === undefined) { gl.uniformMatrix4fv(p.at("uModel"), false, it.at ?? IDENTITY); it.mesh.draw(); }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, W, H);
    gl.clearColor(...(k.haze.map((c) => Math.pow(c, 1 / 2.2)) as [number, number, number]), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const shared = (p: Program) => {
      gl.useProgram(p.id);
      gl.uniformMatrix4fv(p.at("uView"), false, this.view); gl.uniformMatrix4fv(p.at("uLight"), false, light);
      gl.uniform3fv(p.at("uSun"), k.sun); gl.uniform3fv(p.at("uSunCol"), k.sunCol); gl.uniform3fv(p.at("uSky"), k.sky); gl.uniform3fv(p.at("uBounce"), k.bounce);
      gl.uniform3fv(p.at("uHaze"), k.haze); gl.uniform2fv(p.at("uHazeAt"), k.hazeAt); gl.uniform3fv(p.at("uEye"), k.eye); gl.uniform1f(p.at("uTime"), k.time);
      gl.uniform1f(p.at("uShadowOn"), this.shadows ? 1 : 0); gl.uniform1i(p.at("uShadow"), 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    };
    const m = this.model;
    shared(m);
    gl.uniform3fv(m.at("uPush"), k.push); gl.uniform1f(m.at("uAlpha"), 1);
    for (const it of items) if (it.alpha === undefined) { gl.uniformMatrix4fv(m.at("uModel"), false, it.at ?? IDENTITY); it.mesh.draw(); }
    if (this.ground) {
      const p = this.groundP;
      shared(p);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.map); gl.uniform1i(p.at("uMap"), 1);
      gl.uniform4fv(p.at("uMapBox"), this.mapBox); gl.uniform4fv(p.at("uYard"), k.yard); gl.uniform1f(p.at("uGlow"), k.glow);
      gl.bindVertexArray(this.ground.vao); gl.drawArrays(gl.TRIANGLES, 0, this.ground.n);
      gl.activeTexture(gl.TEXTURE0);
    }
    // See-through marks on the ground come last.
    gl.useProgram(m.id);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (const it of items) if (it.alpha !== undefined) { gl.uniform1f(m.at("uAlpha"), it.alpha); gl.uniformMatrix4fv(m.at("uModel"), false, it.at ?? IDENTITY); it.mesh.draw(); }
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  dispose() { this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}
