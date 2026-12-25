// Graphics core: shared uniforms, the world material (Lambert + baked lighting), quality profiles
// and GPU detection. Everything static in a map is lit by three things:
//   baked ambient  - per-vertex ambient occlusion x how much sky the spot can see (rooms are darker)
//   the sun        - live shadow map near the camera, fading to baked per-vertex sun shadows further out
//   baked lamps    - light pools from lamps (used by the dusk map)
// so the per-pixel cost stays close to a plain diffuse material.
import * as THREE from 'three';

export const U = {
  uShC: { value: new THREE.Vector2(0, 0) },        // centre of the live shadow map on the ground
  uShF: { value: new THREE.Vector2(20, 27) },      // blend from live to baked sun shadows over this distance
  uMacro: { value: null },                         // tileable low-frequency noise for large-scale colour variation
  uTime: { value: 0 },
  uLampC: { value: new THREE.Color('#ffd9a0') },
  uLampK: { value: 0 },                            // baked lamp strength (0 = off, day maps)
  uWind: { value: 1 },
  uBounce: { value: new THREE.Color(0.3, 0.3, 0.3) },   // light bouncing around inside rooms (keeps ceilings from going black)
};

// build-time quality knobs (set from the graphics profile before a map is built)
export const BUILD = { foliage: 0.75, aniso: 4 };
export const EXPOSURE = 1.6;

// Filmic look: AgX (soft highlight roll-off, readable interiors) with a punchy grade so it doesn't look washed out
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', () => {
  const src = THREE.ShaderChunk.tonemapping_pars_fragment, a = src.indexOf('vec3 AgXToneMapping( vec3 color ) {'), b = src.indexOf('\n}', a) + 2;
  return src.slice(a, b).replace('AgXToneMapping', 'CustomToneMapping').replace('color = agxDefaultContrastApprox( color );', `color = agxDefaultContrastApprox( color );
	color = pow( color, vec3( 1.18 ) ); { float gl = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ); color = max( vec3( 0.0 ), gl + ( color - gl ) * 1.32 ); }`);
});

// Shadow filters: Medium = one bilinear tap (4 reads, crisp), High = a 4x4 tent (16 reads, soft).
// three.js' own medium filter does 17 reads for every pixel.
{
  let c = THREE.ShaderChunk.shadowmap_pars_fragment;
  const fn = `
	float shBilinear( sampler2D m, vec2 size, vec2 uv, float z ) {
		vec2 st = uv * size - 0.5, f = fract( st ), t = 1.0 / size, b = ( floor( st ) + 0.5 ) * t;
		vec4 d = vec4( texture2DCompare( m, b, z ), texture2DCompare( m, b + vec2( t.x, 0.0 ), z ), texture2DCompare( m, b + vec2( 0.0, t.y ), z ), texture2DCompare( m, b + t, z ) );
		return mix( mix( d.x, d.y, f.x ), mix( d.z, d.w, f.x ), f.y );
	}
	float shTent( sampler2D m, vec2 size, vec2 uv, float z ) {
		vec2 st = uv * size - 0.5, f = fract( st ), t = 1.0 / size, b = ( floor( st ) + 0.5 ) * t;
		vec4 wx = vec4( 1.0 - f.x, 1.0, 1.0, f.x ), wy = vec4( 1.0 - f.y, 1.0, 1.0, f.y );
		float s = 0.0;
		for ( int j = 0; j < 4; j ++ ) for ( int i = 0; i < 4; i ++ ) s += wx[ i ] * wy[ j ] * texture2DCompare( m, b + vec2( float( i ) - 1.0, float( j ) - 1.0 ) * t, z );
		return s / 9.0;
	}
	float getShadow(`;
  c = c.replace('float getShadow(', fn);
  c = c.replace(/#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_VSM \)/, `#if defined( SHADOWMAP_TYPE_PCF )
			shadow = shBilinear( shadowMap, shadowMapSize, shadowCoord.xy, shadowCoord.z );
		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			shadow = shTent( shadowMap, shadowMapSize, shadowCoord.xy, shadowCoord.z );
		#elif defined( SHADOWMAP_TYPE_VSM )`);
  if (!c.includes('shBilinear( shadowMap') || !c.includes('float shTent(')) console.warn('gfx: three.js shadow chunk changed, using its filter');
  else THREE.ShaderChunk.shadowmap_pars_fragment = c;
}

// lights_fragment_begin with the directional shadow line swapped for a live/baked blend
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(
  /#if defined\( USE_SHADOWMAP \) && \( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS \)\s*directionalLightShadow = directionalLightShadows\[ i \];\s*directLight\.color \*= ([^;]+);\s*#endif/,
  (all, expr) => `
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		{
			// only read the shadow map where the sun can matter: lit faces inside the live range
			float shLive = 0.0;
			if ( dot( geometryNormal, directLight.direction ) > 0.0 ) {
				#ifdef HAS_BAKE
				float shFade = smoothstep( uShF.x, uShF.y, length( vWPos.xz - uShC ) );
				shLive = vBake.y;
				if ( shFade < 1.0 && vBake.y > 0.0 ) shLive = mix( ${expr}, vBake.y, shFade );
				else if ( shFade < 1.0 ) shLive = mix( ${expr}, 0.0, shFade );
				#else
				shLive = ${expr};
				#endif
			}
			directLight.color *= shLive;
		}
		#elif defined( HAS_BAKE )
		directLight.color *= vBake.y;
		#endif`);
if (!LIGHTS.includes('HAS_BAKE')) console.warn('gfx: three.js light chunk changed, baked sun shadows disabled');

// opts: map, color, emissive, emissiveI, opacity, doubleSide, macro (0..1 colour variation), wind (metres), windH, bake, flat, vcol
export function worldMat(o = {}) {
  const m = new THREE.MeshLambertMaterial({
    map: o.map || null, color: o.color || '#ffffff', emissive: o.emissive || '#000000', emissiveIntensity: o.emissiveI ?? (o.emissive ? 0.8 : 0),
    flatShading: !!o.flat, vertexColors: !!o.vcol,
  });
  if (o.opacity != null && o.opacity < 1) { m.transparent = true; m.opacity = o.opacity; }
  if (o.doubleSide) m.side = THREE.DoubleSide;
  if (o.noDepth) m.depthWrite = false;
  const bake = o.bake !== false, macro = o.macro || 0, wind = o.wind || 0, windH = o.windH ?? 1;
  m.userData.world = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uMacroK: { value: macro }, uWindA: { value: wind }, uWindH: { value: windH } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        ${bake ? 'attribute vec4 bake; varying vec4 vBake;' : ''}
        varying vec3 vWPos; uniform float uTime; uniform float uWind; uniform float uWindA; uniform float uWindH;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${wind ? `{ float ww = clamp(position.y * uWindH, 0.0, 1.0); float ph = position.x * 0.45 + position.z * 0.35;
          transformed.x += (sin(uTime * 1.6 + ph) + 0.5 * sin(uTime * 3.1 + ph * 2.3)) * uWindA * uWind * ww;
          transformed.z += (cos(uTime * 1.3 + ph * 1.2)) * uWindA * uWind * ww * 0.7; }` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        ${bake ? 'vBake = bake;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${bake ? '#define HAS_BAKE\n        varying vec4 vBake;' : ''}
        varying vec3 vWPos; uniform vec2 uShC; uniform vec2 uShF; uniform sampler2D uMacro; uniform float uMacroK; uniform vec3 uLampC; uniform float uLampK; uniform vec3 uBounce; uniform float uTime;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${macro ? `{ vec3 wn = abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))));
          vec2 mu = wn.y > 0.6 ? vWPos.xz : (wn.x > wn.z ? vWPos.zy : vWPos.xy);
          vec3 mt = texture2D(uMacro, mu * 0.045).rgb; float mn = mt.r * 0.6 + mt.g * 0.4;
          diffuseColor.rgb *= 1.0 + (mn - 0.5) * 2.0 * uMacroK; }` : ''}
        ${o.water ? `{ vec2 wp = vWPos.xz; float w1 = texture2D(uMacro, wp * 0.23 + uTime * vec2(0.012, 0.008)).g, w2 = texture2D(uMacro, wp * 0.31 - uTime * vec2(0.009, 0.013)).g;
          float rip = abs(w1 - w2); float caus = smoothstep(0.05, 0.0, rip); float fr = pow(1.0 - abs(dot(normalize(cameraPosition - vWPos), vec3(0.0, 1.0, 0.0))), 3.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.6 + 0.12, caus * 0.45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.78, 0.9), fr * 0.7); }` : ''}`)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <aomap_fragment>', bake ? `
        reflectedLight.indirectDiffuse *= vBake.x;
        reflectedLight.indirectDiffuse += uBounce * vBake.x * BRDF_Lambert(material.diffuseColor);
        reflectedLight.directDiffuse *= mix(1.0, vBake.x, 0.18);
        reflectedLight.indirectDiffuse += uLampC * (vBake.z * uLampK) * BRDF_Lambert(material.diffuseColor);` : '#include <aomap_fragment>');
  };
  m.customProgramCacheKey = () => `world|${bake ? 1 : 0}|${macro ? 1 : 0}|${wind ? 1 : 0}|${o.water ? 1 : 0}`;
  return m;
}

// ---------------------------------------------------------------- quality
export const PRESETS = {
  low:    { scale: 0.75, dprCap: 1, aa: false, shadows: 'off', shadowSize: 0,    shadowR: 0,  aniso: 2, density: 0.55, foliage: 0.4 },
  medium: { scale: 1,    dprCap: 1, aa: true,  shadows: 'on',  shadowSize: 1024, shadowR: 28, aniso: 4, density: 0.85, foliage: 0.75 },
  high:   { scale: 1,    dprCap: 1.5, aa: true, shadows: 'high', shadowSize: 2048, shadowR: 38, aniso: 8, density: 1,   foliage: 1 },
};
// merge the preset with the player's overrides
export function gfxProfile(s) {
  const P = PRESETS[s.quality] || PRESETS.medium;
  const sh = s.shadows && s.shadows !== 'auto' ? s.shadows : P.shadows;
  return {
    ...P,
    renderScale: Math.max(0.4, Math.min(1.5, (s.resScale || 1) * P.scale)),
    shadows: sh,
    shadowSize: sh === 'off' ? 0 : sh === 'high' ? 2048 : 1024,
    shadowR: sh === 'high' ? 38 : 28,
    aa: s.aa === undefined || s.aa === null ? P.aa : !!s.aa,
  };
}
export function pixelRatio(s) {
  const P = gfxProfile(s), dpr = window.devicePixelRatio || 1;
  return Math.max(0.35, Math.min(dpr, P.dprCap) * P.renderScale * (s._dyn || 1));
}

// ---------------------------------------------------------------- which GPU is the browser actually using?
export function gpuInfo(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    let raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    raw = String(raw || '');
    let name = raw;
    const m = raw.match(/^ANGLE \(([^,]+),\s*(.+?)\s*(?:\(0x[0-9A-Fa-f]+\))?\s*(?:Direct3D|OpenGL|Metal|vs_|,|\))/);
    if (m) name = m[2].trim();
    name = name.replace(/\(TM\)|\(R\)/gi, '').replace(/\s+/g, ' ').replace(/,.*$/, '').trim();
    const soft = /swiftshader|llvmpipe|software|basic render/i.test(raw);
    const arc = /arc/i.test(name);
    const integrated = !soft && ((/intel/i.test(name) && !arc) || /radeon graphics|vega \d+$|radeon (6[0-9]{2}|7[0-9]{2}|8[0-9]{2})m/i.test(name) || /^adreno|^mali|^apple gpu/i.test(name));
    return { name: name || 'Unknown GPU', raw, integrated, software: soft };
  } catch { return { name: 'Unknown GPU', raw: '', integrated: false, software: false }; }
}
