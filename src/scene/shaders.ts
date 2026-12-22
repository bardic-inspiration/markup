/**
 * Arctic shading. Values are "light", not colour: `encode` and `decode` convert, so light
 * can be averaged over many samples before it is clamped to paper white.
 */

const DARK = 0.57;
const RANGE = 0.415;
/** The page's white, as light. */
export const WHITE = (1 - DARK) / RANGE;

const TONE = /* glsl */ `
  const float DARK = ${DARK.toFixed(3)};
  const float RANGE = ${RANGE.toFixed(3)};
  vec3 encode(vec3 c) { return (c - DARK) / RANGE; }
  vec3 decode(vec3 l) { return clamp(DARK + RANGE * l, 0.0, 1.0); }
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
 * mode 0: quick shading for a moving camera, no shadows.
 * mode 1: one light sample with its shadow, to be averaged.
 * mode 2: paper white, only to hide lines behind it.
 * mode 3: distance along the view axis, for hidden-line removal.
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
  ${TONE}
  void main() {
    if (mode == 2) { color = vec4(encode(vec3(1.0)), 1.0); return; }
    if (mode == 3) { color = vec4(dot(vWorld - eye, forward), 0.0, 0.0, 1.0); return; }
    vec3 n = dot(vNormal, vNormal) < 0.25 ? cross(dFdx(vWorld), dFdy(vWorld)) : vNormal;
    n = normalize(n);
    vec3 toEye = parallel ? -forward : eye - vWorld;
    if (dot(n, toEye) < 0.0) n = -n;
    float bounce = 0.16 * (0.5 - 0.5 * n.z);
    if (mode == 0) {
      float sky = 0.5 + 0.5 * n.z;
      color = vec4(vec3(0.72 * sky + 0.34 * max(dot(n, key), 0.0) + bounce), 1.0);
      return;
    }
    float facing = dot(n, light);
    float lit = 0.0;
    if (facing > 0.0) {
      vec3 s = (shadowMatrix * vec4(vWorld + n * offset, 1.0)).xyz * 0.5 + 0.5;
      lit = facing * step(s.z, texture(shadow, s.xy).r);
    }
    color = vec4(vec3(lit * weight + bounce), 1.0);
  }
`;

export const LINE_VERTEX = /* glsl */ `
  void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
export const LINE_FRAGMENT = /* glsl */ `
  out vec4 color;
  uniform float grey;
  uniform float alpha;
  ${TONE}
  void main() { color = vec4(encode(vec3(grey)), alpha); }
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
