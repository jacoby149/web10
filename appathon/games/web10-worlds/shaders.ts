const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
`

/** Shared by everything that needs the air's colour, so far things melt into the real sky. */
const AIR = `
uniform vec3 uEye, uSun, uDirect, uAmbient, uBounce, uZenith, uHorizon, uGlow, uCloud, uWater;
uniform float uTime, uStars, uLamps, uWet, uFogDist;
uniform int uFloor; // 0: a sea of clouds, 1: open water
const float SEA = 14.875;
const float CLOUDS = -26.0;
float hash2(vec2 p) { vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return v / .9375; }
vec3 air(vec3 d) {
  float h = max(d.y, 0.);
  float s = max(dot(d, uSun), 0.);
  return mix(uHorizon, uZenith, 1. - exp(-h * 4.2)) + uGlow * (pow(s, 5.) * .22 + pow(s, 48.) * .35);
}
vec3 fog(vec3 color, vec3 toward, float far) {
  if (uWet > .5) return mix(color * vec3(.5, .85, 1.), uWater * .8, 1. - exp(-far * .07));
  float dist = max(48., uFogDist);
  float amount = smoothstep(dist * 0.65, dist, far);
  return mix(color, air(vec3(toward.x, max(toward.y, 0.), toward.z)), amount * amount);
}
vec4 water(vec3 p, vec3 view, float lit, float sky) {
  vec2 q = p.xz;
  vec2 slope = vec2(cos(q.x * .9 + uTime * 1.1) + cos(q.x * .5 - q.y * 1.3 + uTime * 1.4), cos(q.y * 1.1 - uTime * .9) + cos(q.y * .6 + q.x * 1.2 - uTime * 1.2));
  float far = distance(p, uEye);
  vec3 n = normalize(vec3(slope.x * .035, 1., slope.y * .035) * vec3(1. / (1. + far * .02), 1., 1. / (1. + far * .02)));
  vec3 r = reflect(view, n); r.y = abs(r.y);
  float fresnel = .04 + .96 * pow(1. - abs(dot(n, view)), 5.);
  vec3 deep = uWater * (uAmbient * 1.1 + uDirect * max(uSun.y, 0.) * lit * .75) * mix(.35, 1.25, sky);
  vec3 color = mix(deep, air(r) * mix(.3, 1., sky), fresnel);
  color += uDirect * lit * (pow(max(dot(r, uSun), 0.), 260.) * 2.2 + step(.93, noise(q * 1.7 + uTime * .35) * noise(q * 1.3 - uTime * .3) * 1.6) * .12);
  return vec4(color, mix(.72, .97, fresnel));
}
vec3 show(vec3 c) { return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
`

export const SKY_VERT = `${HEAD}
uniform vec3 uForward, uRight, uUp;
out vec3 vDir;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vDir = uForward + uRight * p.x + uUp * p.y;
  gl_Position = vec4(p, 1., 1.);
}`

export const SKY_FRAG = `${HEAD}${AIR}
in vec3 vDir;
out vec4 color;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = air(d);
  if (d.y < 0. && uFloor == 1 && uEye.y > SEA) {
    float t = (SEA - uEye.y) / d.y;
    vec3 p = uEye + d * t;
    c = fog(water(p, d, 1., 1.).rgb, d, t);
    c = mix(c, uHorizon, smoothstep(150., 1400., t));
  } else if (d.y < 0. && uFloor == 0 && uEye.y > CLOUDS) {
    float t = (CLOUDS - uEye.y) / d.y;
    vec2 p = (uEye + d * t).xz * .013 + uTime * .0035;
    float here = fbm(p + fbm(p * 1.7) * .5);
    float lee = fbm(p - normalize(uSun.xz) * .09 + fbm(p * 1.7) * .5);
    float puff = smoothstep(.22, .78, here);
    vec3 lit = uCloud * (.8 + .25 * puff + clamp((here - lee) * 1.5, -.22, .22));
    c = mix(mix(uZenith, uCloud, .3), lit, puff);
    c = mix(c, uHorizon, 1. - exp(-t * .0034));
  } else if (d.y > 0.) {
    float s = dot(d, uSun);
    c += mix(uDirect * 1.4, vec3(.9, .93, 1.), uStars) * smoothstep(.9988, .9992, s);
    if (uStars > 0.) {
      vec3 q = d * 110.; vec3 cell = floor(q);
      float star = hash3(cell);
      c += uStars * step(.99, star) * smoothstep(.5, .1, length(fract(q) - .5)) * (.35 + .65 * hash3(cell + 7.)) * smoothstep(0., .25, d.y);
    }
    vec2 p = (uEye.xz + d.xz / (d.y + .06) * 90.) * .006 + uTime * .002;
    float wisp = smoothstep(.5, .78, fbm(p)) * smoothstep(.03, .3, d.y) * .75;
    c = mix(c, uCloud, wisp * (1. - uStars * .6));
  }
  if (uWet > .5) c = uWater * .8;
  color = vec4(show(c), 1.);
}`

const CORNER = `
layout(location = 0) in vec4 aPlace; // x y z face
layout(location = 1) in vec4 aLook;  // block shade daylight lamplight
`

export const WORLD_VERT = `${HEAD}${CORNER}
uniform mat4 uCamera, uShade;
uniform vec2 uChunkOffset;
uniform float uTime;
out vec3 vWorld;
out vec4 vLook;
out vec4 vShade;
flat out vec3 vNormal;
flat out int vFace;
flat out int vBlock;
const vec3 NORMALS[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
void main() {
  int face = int(aPlace.w + .5);
  vec3 p = aPlace.xyz + vec3(uChunkOffset.x, 0., uChunkOffset.y);
  bool plant = face == 6 || face == 7;
  if (plant) {
    if (face == 7) p.xz += vec2(sin(uTime * 1.6 + p.x * .7 + p.z), cos(uTime * 1.3 + p.z * .8)) * .06;
    vNormal = vec3(0, 1, 0);
  } else {
    if (face >= 8) { face -= 8; p.y -= .125; }
    vNormal = NORMALS[face];
  }
  vFace = plant ? 6 : face;
  vBlock = int(aLook.x + .5);
  vWorld = p;
  vLook = vec4(plant ? aPlace.w - 6. : 0., aLook.y / 3., aLook.zw / 255.);
  vShade = uShade * vec4(p + vNormal * .14, 1.);
  gl_Position = uCamera * vec4(p, 1.);
}`

export const WORLD_FRAG = `${HEAD}${AIR}
uniform vec3 uTops[32], uSides[32];
uniform sampler2DShadow uShadow;
uniform int uPass; // 0 solid, 1 plants, 2 see-through
in vec3 vWorld;
in vec4 vLook;
in vec4 vShade;
flat in vec3 vNormal;
flat in int vFace;
flat in int vBlock;
out vec4 color;
const int GRASS = 1, SNOW = 5, WATER = 6, LAMP = 16, TALL = 28, DAISY = 31;

float sunlight() {
  vec3 p = vShade.xyz * .5 + .5;
  float s = 0.;
  for (int i = 0; i < 4; i++) s += texture(uShadow, vec3(p.xy + (vec2(i & 1, i >> 1) - .5) * 1.3 / 2048., p.z - .0007));
  return s * .25;
}
void main() {
  vec3 view = normalize(vWorld - uEye);
  float far = distance(vWorld, uEye);
  // Edge samples can interpolate a hair below zero, and pow() of that is NaN.
  vec4 look = clamp(vLook, 0., 1.);
  float sky = pow(look.z, 1.4), lamp = pow(look.w, 2.2) * uLamps;
  float sun = sunlight();

  if (uPass == 2 && vBlock == WATER) {
    vec4 w = water(vWorld, view, sun, sky);
    if (vFace != 2) {
      float side = dot(vWorld.xz, abs(vNormal.zx));
      float streak = noise(vec2(side * 3.5, vWorld.y * .35 + uTime * 2.6)) * .6 + noise(vec2(side * 8., vWorld.y * .8 + uTime * 4.)) * .4;
      w = vec4(mix(w.rgb, uCloud * (uAmbient + uDirect * .5), smoothstep(.45, .75, streak) * .6), .82);
    }
    w.rgb += vec3(1., .62, .26) * lamp * .25;
    if (uFloor == 0) w.a *= smoothstep(0., 13., vWorld.y);
    color = vec4(show(fog(w.rgb, view, far)), w.a);
    return;
  }

  vec3 inside = vWorld - vNormal * .02;
  vec3 cell = floor(inside);
  vec3 base = vFace == 2 ? uTops[vBlock] : uSides[vBlock];
  float shade = mix(.42, 1., look.y);
  float alpha = 1.;
  if (uPass == 1) {
    shade = .75 + .25 * vLook.x;
    vec2 uv = vec2(vLook.y, vLook.x);
    vec3 leaf = uTops[TALL];
    float bend = (uv.y * uv.y) * .06;
    if (vBlock == TALL) {
      float blade = fract(uv.x * 5. + bend * 3.), at = floor(uv.x * 5. + bend * 3.);
      float tall = .45 + .5 * hash2(vec2(at, cell.x + cell.z * 7.));
      if (uv.y > tall || abs(blade - .5) > .42 * (1. - uv.y / tall)) discard;
      base = mix(leaf * .6, leaf * 1.1, uv.y);
    } else {
      float r = distance(uv, vec2(.5, .6));
      float petals = .125 + .035 * cos(atan(uv.y - .6, uv.x - .5) * 5.);
      bool stem = abs(uv.x - .5) < .025 && uv.y < .6;
      bool frond = uv.y < .3 && abs(abs(uv.x - .5) - uv.y * .7) < .04;
      if (r < .048) base = vBlock == DAISY ? vec3(.95, .55, .06) : vec3(.12, .06, .08);
      else if (r < petals) base = uTops[vBlock];
      else if (stem || frond) base = leaf * .7;
      else discard;
    }
  } else {
    float vary = hash3(cell + .5) - .5;
    base *= 1. + vary * (vBlock >= 8 && vBlock <= 10 ? .3 : .09);
    // Turf hangs over the edge of its earth.
    if ((vBlock == GRASS || vBlock == SNOW) && vFace != 2 && vFace != 3 && fract(inside.y - .001) > .74 + .1 * step(.5, fract(dot(floor(inside.xz * 4.), vec2(.5))))) base = uTops[vBlock] * .92;
  }
  float face = uPass == 1 ? .85 : max(dot(vNormal, uSun), 0.);
  vec3 light = mix(uBounce, uAmbient, vNormal.y * .5 + .5) * (.07 + .93 * sky) * shade;
  light += uDirect * face * sun * mix(1., shade, .35);
  light += vec3(1., .6, .24) * lamp * 1.15 * shade;
  if (vBlock == LAMP) light = max(light, vec3(1., .86, .6) * (.55 + .6 * uLamps));
  vec3 c = base * light;
  if (uPass == 2) {
    vec2 q = abs(fract(vFace < 2 ? inside.yz : vFace < 4 ? inside.xz : inside.xy) - .5);
    alpha = mix(.2, .8, smoothstep(.43, .45, max(q.x, q.y)));
    c = mix(c, air(reflect(view, vNormal)), .3);
  }
  if (uFloor == 0) c = mix(c, uCloud * .85, smoothstep(16., -22., vWorld.y) * .5);
  color = vec4(show(fog(c, view, far)), alpha);
}`

export const SHADE_VERT = `${HEAD}${CORNER}
uniform mat4 uShade;
uniform vec2 uChunkOffset;
void main() { gl_Position = uShade * vec4(aPlace.xyz + vec3(uChunkOffset.x, 0., uChunkOffset.y), 1.); }`
export const SHADE_FRAG = `${HEAD}
void main() {}`

/** The wand's promise: one cube per block about to change, or a thin frame round the block in reach. */
export const GHOST_VERT = `${HEAD}
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec4 aCell;
uniform mat4 uCamera;
uniform float uSwell;
uniform vec3 uSize;
uniform vec2 uTurn;
out vec3 vAt;
flat out int vBlock;
void main() {
  vAt = aCorner;
  vBlock = int(aCell.w + .5);
  vec3 p = (aCorner - .5) * (1. + uSwell) * uSize;
  p.xz = vec2(p.x * uTurn.x + p.z * uTurn.y, p.z * uTurn.x - p.x * uTurn.y);
  gl_Position = uCamera * vec4(aCell.xyz + p + .5, 1.);
}`
export const GHOST_FRAG = `${HEAD}
uniform vec3 uTops[32];
uniform int uMode; // 0 depth only, 1 build, 2 dig, 3 frame, 4 a person
uniform vec3 uTint;
uniform float uTime;
in vec3 vAt;
flat in int vBlock;
out vec4 color;
void main() {
  if (uMode == 4) { vec3 n = abs(vAt - .5); float s = n.y >= max(n.x, n.z) ? (vAt.y > .5 ? 1. : .5) : n.x > n.z ? .74 : .86; color = vec4(uTint * s, 1.); return; }
  vec3 q = abs(vAt - .5);
  float a = max(q.x, max(q.y, q.z)), c = min(q.x, min(q.y, q.z)), b = q.x + q.y + q.z - a - c;
  float edge = smoothstep(.455, .475, b);
  if (uMode == 3) { if (b < .478) discard; color = vec4(.06, .08, .16, .85); return; }
  float beat = .5 + .5 * sin(uTime * 4.);
  vec3 base = uMode == 2 ? vec3(.95, .22, .16) : pow(uTops[vBlock], vec3(1. / 2.2));
  color = vec4(mix(base, vec3(1), edge * .75), mix(.5 + .12 * beat, .95, edge));
}`
