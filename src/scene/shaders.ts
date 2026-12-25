/**
 * Arctic shading: a white card model under a studio sky. Values are "light", not color:
 * `encode` and `decode` convert, so light can be averaged over many samples before it is
 * turned into a tone.
 */

/** The tone where no light reaches, and how far light lifts it. */
const DARK = 0.4;
const RANGE = 0.517;
/** Below 1, so that shade opens up and lit faces stay close to white. */
const CURVE = 0.72;
/** Slope for tones darker than any shade: edge lines. */
const INK = 0.4;

/** A gray tone as light. */
export const light = (tone: number) => (tone < DARK ? (tone - DARK) / INK : ((tone - DARK) / RANGE) ** (1 / CURVE));

/** The table everything lies on. Lit faces are brighter than it, so white models stand out. */
export const BOARD = 0.886;

/** How much comes from the sky, and from the sun. */
export const SKY = 0.62;
export const SUN = 0.66;

const TONE = /* glsl */ `
  const float DARK = ${DARK.toFixed(3)};
  const float RANGE = ${RANGE.toFixed(3)};
  const float CURVE = ${CURVE.toFixed(3)};
  const float INK = ${INK.toFixed(3)};
  const float SKY = ${SKY.toFixed(3)};
  const float SUN = ${SUN.toFixed(3)};
  vec3 encode(vec3 c) { return mix(pow(max((c - DARK) / RANGE, 0.0), vec3(1.0 / CURVE)), (c - DARK) / INK, lessThan(c, vec3(DARK))); }
  vec3 decode(vec3 l) { return clamp(mix(DARK + RANGE * pow(max(l, 0.0), vec3(CURVE)), DARK + INK * l, lessThan(l, vec3(0.0))), 0.0, 1.0); }
`;

/** Whether light reaches a point. Off the edge of the map nothing is in the way. */
const SHADOW = /* glsl */ `
  float reaches(sampler2D map, mat4 m, vec3 at) {
    vec3 s = (m * vec4(at, 1.0)).xyz * 0.5 + 0.5;
    if (any(lessThan(s.xy, vec2(0.0))) || any(greaterThan(s.xy, vec2(1.0)))) return 1.0;
    return step(min(s.z, 1.0), texture(map, s.xy).r);
  }
  /** The same with a soft rim, for the one shadow a moving view has. */
  float softly(sampler2D map, mat4 m, vec3 at) {
    vec2 texel = 1.0 / vec2(textureSize(map, 0));
    float sum = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      mat4 moved = m;
      moved[3].xy += vec2(i, j) * texel * 2.4;
      sum += reaches(map, moved, at);
    }
    return sum / 9.0;
  }
`;

export const MESH_VERTEX = /* glsl */ `
  out vec3 vWorld;
  out vec3 vNormal;
  void main() {
    vWorld = position;
    vNormal = normal;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;

/**
 * mode 0: quick shading for a moving camera, with the sun's shadow only.
 * mode 1: one light sample with its shadow, to be averaged.
 * mode 2: paper white, only to hide lines behind it.
 * mode 3: distance along the view axis and whether the sun reaches, for the sketch mode.
 */
export const MESH_FRAGMENT = /* glsl */ `
  in vec3 vWorld;
  in vec3 vNormal;
  out vec4 color;
  uniform int mode;
  uniform vec3 eye;
  uniform vec3 forward;
  uniform bool parallel;
  uniform vec3 light;
  uniform float weight;
  uniform vec3 key;
  uniform sampler2D shadow;
  uniform mat4 shadowMatrix;
  uniform float offset;
  uniform sampler2D sunShadow;
  uniform mat4 sunMatrix;
  ${TONE}
  ${SHADOW}
  void main() {
    if (mode == 2) { color = vec4(encode(vec3(1.0)), 1.0); return; }
    vec3 n = dot(vNormal, vNormal) < 0.25 ? cross(dFdx(vWorld), dFdy(vWorld)) : vNormal;
    n = normalize(n);
    vec3 toEye = parallel ? -forward : eye - vWorld;
    if (dot(n, toEye) < 0.0) n = -n;
    float bounce = 0.2 * (0.5 - 0.5 * n.z);
    vec3 off = vWorld + n * offset;
    if (mode == 3) {
      float sunny = dot(n, key) > 0.05 ? softly(sunShadow, sunMatrix, off) : 0.0;
      color = vec4(dot(vWorld - eye, forward), sunny, 0.0, 1.0);
      return;
    }
    if (mode == 0) {
      float sky = 0.42 + (n.z > 0.0 ? 0.58 : 0.4) * n.z * abs(n.z);
      float sun = max(dot(n, key), 0.0);
      if (sun > 0.0) sun *= softly(sunShadow, sunMatrix, off);
      color = vec4(vec3(SKY * sky + SUN * sun + bounce), 1.0);
      return;
    }
    float facing = dot(n, light);
    float lit = facing > 0.0 ? facing * reaches(shadow, shadowMatrix, off) : 0.0;
    color = vec4(vec3(lit * weight + bounce), 1.0);
  }
`;

export const FLOOR_VERTEX = /* glsl */ `
  out vec3 vWorld;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

/** The table under a model: nothing but the shade that falls on it, fading out with distance. */
export const FLOOR_FRAGMENT = /* glsl */ `
  in vec3 vWorld;
  out vec4 color;
  uniform int mode;
  uniform vec3 light;
  uniform float weight;
  uniform vec3 key;
  uniform sampler2D shadow;
  uniform mat4 shadowMatrix;
  uniform sampler2D sunShadow;
  uniform mat4 sunMatrix;
  uniform vec3 center;
  uniform float radius;
  ${TONE}
  ${SHADOW}
  void main() {
    if (mode == 3) { color = vec4(1e20, softly(sunShadow, sunMatrix, vWorld), 0.0, 1.0); return; }
    float full = SKY + SUN * key.z;
    float lost = mode == 0
      ? SUN * key.z * (1.0 - softly(sunShadow, sunMatrix, vWorld))
      : light.z * weight * (1.0 - reaches(shadow, shadowMatrix, vWorld));
    float fade = 1.0 - smoothstep(0.9, 2.0, distance(vWorld.xy, center.xy) / radius);
    color = vec4(encode(vec3(${BOARD.toFixed(3)})) * (1.0 - fade * lost / full), 1.0);
  }
`;

/**
 * Edge lines. `size` is how wide the faces beside the edge are; where they shrink to a few
 * pixels the line fades with them, so louvers and branches don't clot into black.
 */
export const LINE_VERTEX = /* glsl */ `
  in float size;
  out float vStrength;
  uniform float rows;
  void main() {
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    float pixels = size * projectionMatrix[1][1] * rows * 0.5 / max(gl_Position.w, 1e-6);
    vStrength = mix(0.16, 1.0, smoothstep(1.0, 10.0, pixels));
  }
`;
export const LINE_FRAGMENT = /* glsl */ `
  in float vStrength;
  out vec4 color;
  uniform float gray;
  uniform float alpha;
  ${TONE}
  void main() { color = vec4(encode(vec3(gray)), alpha * vStrength); }
`;

/**
 * Placed ink: each piece of a line is a bar with round ends, a fixed width on screen. Its colors
 * are the ink's own, not light, and it is laid over the finished picture.
 */
export const INK_VERTEX = /* glsl */ `
  in vec3 from;
  in vec3 to;
  in vec3 tint;
  uniform vec2 size;
  uniform float width;
  uniform float nearest;
  uniform bool parallel;
  flat out vec2 vFrom;
  flat out vec2 vTo;
  flat out vec2 vDepth;
  flat out vec3 vTint;
  flat out vec4 vLens;
  vec2 onScreen(vec3 v) {
    vec4 p = projectionMatrix * vec4(v, 1.0);
    return (p.xy / p.w * 0.5 + 0.5) * size;
  }
  void main() {
    vec3 a = (viewMatrix * vec4(from, 1.0)).xyz;
    vec3 b = (viewMatrix * vec4(to, 1.0)).xyz;
    if (!parallel) {
      // Cut off what is behind the eye.
      vec2 d = -vec2(a.z, b.z);
      if (max(d.x, d.y) <= nearest) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
      if (d.x < nearest) a = mix(a, b, (nearest - d.x) / (d.y - d.x));
      if (d.y < nearest) b = mix(b, a, (nearest - d.y) / (d.x - d.y));
    }
    vFrom = onScreen(a);
    vTo = onScreen(b);
    vDepth = -vec2(a.z, b.z);
    vTint = tint;
    vLens = vec4(projectionMatrix[2][2], projectionMatrix[3][2], projectionMatrix[2][3], projectionMatrix[3][3]);
    vec2 run = vTo - vFrom;
    vec2 along = dot(run, run) > 1e-8 ? normalize(run) : vec2(1.0, 0.0);
    vec2 corner = position.xy * (width * 0.5 + 1.0);
    vec2 at = (position.x < 0.0 ? vFrom : vTo) + along * corner.x + vec2(-along.y, along.x) * corner.y;
    // Always inside the near and far planes: ink reaches past the models, and hides by the veil.
    gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0);
  }
`;
/** `veil` is the depth of the models. Behind them a line is thinner and faint. */
export const INK_FRAGMENT = /* glsl */ `
  flat in vec2 vFrom;
  flat in vec2 vTo;
  flat in vec2 vDepth;
  flat in vec3 vTint;
  flat in vec4 vLens;
  out vec4 color;
  uniform sampler2D veil;
  uniform float width;
  uniform float slack;
  uniform bool parallel;
  void main() {
    vec2 run = vTo - vFrom;
    vec2 at = gl_FragCoord.xy - vFrom;
    float t = clamp(dot(at, run) / max(dot(run, run), 1e-8), 0.0, 1.0);
    float depth = parallel ? mix(vDepth.x, vDepth.y, t) : 1.0 / mix(1.0 / vDepth.x, 1.0 / vDepth.y, t);
    float raw = texelFetch(veil, ivec2(gl_FragCoord.xy), 0).r;
    float z = raw * 2.0 - 1.0;
    float surface = -(vLens.y - z * vLens.w) / (z * vLens.z - vLens.x);
    float behind = raw < 1.0 ? smoothstep(slack, slack * 2.0, depth - surface) : 0.0;
    float reach = width * 0.5 * mix(1.0, 0.7, behind);
    float alpha = clamp(reach + 0.5 - distance(at, run * t), 0.0, 1.0) * mix(1.0, 0.3, behind);
    color = vec4(vTint * alpha, alpha);
  }
`;
export const LAY_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D map;
  void main() { color = texture(map, vUv); }
`;

export const SHEET_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
export const SHEET_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D map;
  ${TONE}
  void main() { color = vec4(encode(texture(map, vUv).rgb), 1.0); }
`;

export const SCREEN_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
/** Adds one sample to the running sum. */
export const ADD_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D map;
  void main() { color = vec4(texture(map, vUv).rgb, 1.0); }
`;
/** Quick shading giving way to the averaged light as samples come in. */
export const SHOW_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D quick;
  uniform sampler2D sum;
  uniform float count;
  uniform float blend;
  ${TONE}
  void main() {
    vec3 l = texture(quick, vUv).rgb;
    if (count > 0.0) l = mix(l, texture(sum, vUv).rgb / count, blend);
    color = vec4(decode(l), 1.0);
  }
`;
