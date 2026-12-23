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
