// The footer photograph seen through moving water: it bends, light ripples over it, and
// sun rays slant down from the surface. Decorative only. Without WebGL the plain photograph stays.

const VERTEX = 'attribute vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }';
const FRAGMENT = `
precision highp float;
uniform vec2 size;    // canvas, in device pixels
uniform float unit;   // device pixels in one unit of p, so everything keeps its size on any screen
uniform float t;
uniform sampler2D photo;

vec2 hash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// Light gathers in thin bright lines between cells that slowly change shape.
float web(vec2 p, float time) {
  p += .22 * vec2(sin(p.y * 2.3 + time * .7), cos(p.x * 2.1 - time * .6));
  vec2 cell = floor(p), f = fract(p);
  float near = 9., next = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 h = hash(cell + g);
    float d = length(g + .5 + .42 * sin(time * .55 + 6.283 * h) - f);
    if (d < near) { next = near; near = d; } else if (d < next) next = d;
  }
  return pow(1. - smoothstep(0., .46, next - near), 2.6);
}

// The photograph on the bed of the water, already bent and lit.
vec3 bed(vec2 p) {
  vec2 bend = vec2(sin(p.y * 7. + t * .7) + .5 * sin(p.y * 13. - t * .55 + p.x * 4.),
                   sin(p.x * 6. - t * .6) + .5 * sin(p.x * 11. + t * .45 + p.y * 5.)) * .0062
            + vec2(sin(p.y * 2.3 + t * .55), cos(p.x * 1.9 + t * .45)) * .009; // the slow swell
  vec2 uv = (p * unit - size * .5) / (max(size.x, size.y) * 1.1) + .5 + bend + .007 * vec2(sin(t * .09), cos(t * .11));
  float light = web(p * 2.9 + bend * 16. + t * vec2(.05, .03), t) * .6 + web(p * 4.5 + 9. - bend * 16. - t * vec2(.04, -.02), t * 1.15) * .4;
  return texture2D(photo, uv).rgb * vec3(.66, .88, .92) * (.6 + 1.35 * light)
       + vec3(.012, .035, .042) + vec3(.018, .042, .046) * light;
}

float noise(float x, float row) {
  float f = fract(x);
  return mix(hash(vec2(floor(x), row)).x, hash(vec2(floor(x) + 1., row)).x, f * f * (3. - 2. * f));
}

// Sunlight broken up by the surface: beams that fan out from one point above the water,
// slowly shift, and fade as they go deeper.
float sun(vec2 p) {
  vec2 top = size / unit;
  vec2 way = p - vec2(top.x * .7, top.y + .75);
  float angle = atan(way.x, -way.y) + .008 * sin(p.y * 5. + t * .5);
  float wide = noise(angle * 9. + t * .07, 1.) * noise(angle * 15. - t * .1, 2.);
  float fine = noise(angle * 34. + t * .16, 3.) * noise(angle * 52. - t * .2, 4.);
  float beams = smoothstep(.08, .62, wide) + .35 * smoothstep(.15, .8, fine) * smoothstep(.05, .4, wide);
  float depth = max(top.y - p.y, 0.);
  return (beams + .12) * exp(-depth * .95) * (1. - smoothstep(.55, 1.25, abs(angle)));
}

void main() {
  vec2 p = gl_FragCoord.xy / unit;
  float rays = sun(p);
  vec3 col = bed(p) * (1. + .35 * rays) + vec3(.06, .085, .075) * rays;
  col = .38 * (1. - exp(-col * 1.85));                  // never bright enough to hide white text
  col += (hash(gl_FragCoord.xy).x - .5) / 255.;         // fine grain, so the soft light shows no bands
  gl_FragColor = vec4(col, 1.);
}`;

export async function water(home, src, isStill) {
  const canvas = document.createElement('canvas');
  canvas.className = 'water';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);

  const image = new Image();
  image.src = src;
  await image.decode();
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
  for (const [name, value] of [['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE'], ['MIN_FILTER', 'LINEAR']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl[value]);

  const at = (name) => gl.getUniformLocation(program, name);
  const [size, unit, t] = [at('size'), at('unit'), at('t')];
  let time = 20;
  let last = 0;
  let frame = 0;
  const pace = matchMedia('(pointer: coarse)').matches ? 30 : 0; // half the pictures on a phone, to spare its battery
  let stale = true; // true when the picture must be drawn even though nothing moves
  function draw(now) {
    frame = requestAnimationFrame(draw);
    const gone = now - last;
    if (gone < pace && !stale) return;
    last = now;
    if (isStill() && !stale) return;
    if (!isStill()) time += Math.min(gone, 100) / 1000;
    stale = false;
    gl.uniform1f(t, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  new ResizeObserver(() => {
    const scale = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(home.clientWidth * scale);
    canvas.height = Math.round(home.clientHeight * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(unit, 500 * scale);
    stale = true;
  }).observe(home);
  // Drawn only while the footer is on screen.
  new IntersectionObserver(([{ isIntersecting }]) => {
    cancelAnimationFrame(frame);
    if (isIntersecting) { stale = true; frame = requestAnimationFrame(draw); }
  }).observe(home);
  canvas.addEventListener('webglcontextlost', () => { cancelAnimationFrame(frame); canvas.remove(); });
  home.prepend(canvas);
}
