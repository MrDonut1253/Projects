/* =========================================================
   Nachbearbeitung (Post-Processing)
   ---------------------------------------------------------
   Szene in HDR rendern → helle Stellen herausfiltern → weich
   zeichnen (Bloom: Lampen, Mündungsfeuer, Laser, Notausgang
   leuchten) → zusammensetzen mit Farbstimmung (kühle Schatten,
   warme Lichter), Tone-Mapping, Vignette und Filmkorn.
   Bei „Grafik: Niedrig“ ausgeschaltet.
   ========================================================= */
const POST = { ok: false, on: false };
const FS_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

function postInit() {
  const r = R3.renderer;
  const ext = n => r.extensions.has(n);
  const hdr = r.capabilities.isWebGL2 && (ext('EXT_color_buffer_float') || ext('EXT_color_buffer_half_float'));
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const rt = (o) => new THREE.WebGLRenderTarget(4, 4, Object.assign({ type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }, o));
  POST.scene = rt({ depthBuffer: true, samples: r.capabilities.isWebGL2 ? 2 : 0 });
  POST.a = rt(); POST.b = rt();
  POST.hdr = hdr;
  POST.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  POST.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  POST.quad.frustumCulled = false;
  POST.qs = new THREE.Scene(); POST.qs.add(POST.quad);
  const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FS_VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  // helle Anteile (weicher Schwellwert)
  POST.bright = mat(`uniform sampler2D tSrc; uniform float uTh; varying vec2 vUv;
    void main() { vec3 c = texture2D( tSrc, vUv ).rgb; float l = max( c.r, max( c.g, c.b ) );
      float k = smoothstep( uTh, uTh + 0.6, l ); gl_FragColor = vec4( c * k, 1.0 ); }`,
    { tSrc: { value: null }, uTh: { value: hdr ? 1.5 : 0.8 } });
  // Gauß-Weichzeichner (9 Abtastungen) in eine Richtung
  POST.blur = mat(`uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
    void main() {
      vec3 s = texture2D( tSrc, vUv ).rgb * 0.2270270270;
      s += texture2D( tSrc, vUv + uDir * 1.3846153846 ).rgb * 0.3162162162;
      s += texture2D( tSrc, vUv - uDir * 1.3846153846 ).rgb * 0.3162162162;
      s += texture2D( tSrc, vUv + uDir * 3.2307692308 ).rgb * 0.0702702703;
      s += texture2D( tSrc, vUv - uDir * 3.2307692308 ).rgb * 0.0702702703;
      gl_FragColor = vec4( s, 1.0 ); }`,
    { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
  // Zusammensetzen
  POST.comp = mat(`uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uExp; uniform float uTime;
    uniform float uHurt; uniform vec2 uRes; varying vec2 vUv;
    // ACES wie in three.js (damit die Helligkeit gleich bleibt)
    vec3 laRRT( vec3 v ) { vec3 a = v * ( v + 0.0245786 ) - 0.000090537; vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081; return a / b; }
    vec3 laAces( vec3 c ) {
      const mat3 I = mat3( vec3( 0.59719, 0.07600, 0.02840 ), vec3( 0.35458, 0.90834, 0.13383 ), vec3( 0.04823, 0.01566, 0.83777 ) );
      const mat3 O = mat3( vec3( 1.60475, -0.10208, -0.00327 ), vec3( -0.53108, 1.10813, -0.07276 ), vec3( -0.07367, -0.00605, 1.07602 ) );
      c = I * ( c / 0.6 ); c = laRRT( c ); return clamp( O * c, 0.0, 1.0 ); }
    vec3 laSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
    float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
    void main() {
      vec3 c = texture2D( tScene, vUv ).rgb;
      c += texture2D( tBloom, vUv ).rgb * uBloom;
      // Farbstimmung: Schatten neutral und entsättigt, Lichter warm (Konzeptbild)
      float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      vec3 sh = mix( vec3( l ), c, 0.6 ) * vec3( 1.0, 0.98, 0.95 );
      c = mix( sh, c * vec3( 1.1, 1.0, 0.84 ), smoothstep( 0.05, 0.6, l ) );
      c = laAces( c * uExp );
      // Vignette (bei Schaden rötlich)
      vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
      float v = smoothstep( 0.95, 0.35, length( d ) );
      c *= mix( 0.35, 1.0, v );
      c = mix( c, vec3( 0.5, 0.0, 0.0 ), ( 1.0 - v ) * uHurt * 0.6 );
      c = laSRGB( c );
      // Filmkorn
      c += ( hash( vUv * uRes + fract( floor( uTime * 12.0 ) / 12.0 ) * 91.7 ) - 0.5 ) * 0.015;
      gl_FragColor = vec4( c, 1.0 ); }`,
    { tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0.65 }, uExp: { value: 1.1 }, uTime: { value: 0 }, uHurt: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } });
  POST.ok = true;
}
function postResize() {
  if (!POST.ok) return;
  const s = R3.renderer.getDrawingBufferSize(new THREE.Vector2());
  POST.scene.setSize(s.x, s.y);
  const bw = Math.max(16, Math.round(s.x / 5)), bh = Math.max(16, Math.round(s.y / 5));
  POST.a.setSize(bw, bh); POST.b.setSize(bw, bh);
  POST.comp.uniforms.uRes.value.set(s.x, s.y);
}
function postPass(material, target) {
  POST.quad.material = material;
  R3.renderer.setRenderTarget(target);
  R3.renderer.render(POST.qs, POST.cam);
}
// rendert Szene mit Nachbearbeitung (oder direkt, wenn aus)
function postRender(scene, camera, t, hurt) {
  const r = R3.renderer;
  if (!POST.on) { r.setRenderTarget(null); r.render(scene, camera); return; }
  r.setRenderTarget(POST.scene); r.render(scene, camera);
  // Bloom: hell filtern (1/4 Auflösung), weichzeichnen (waagrecht + senkrecht)
  POST.bright.uniforms.tSrc.value = POST.scene.texture; postPass(POST.bright, POST.a);
  const bl = POST.blur.uniforms;
  bl.tSrc.value = POST.a.texture; bl.uDir.value.set(1 / POST.a.width, 0); postPass(POST.blur, POST.b);
  bl.tSrc.value = POST.b.texture; bl.uDir.value.set(0, 1 / POST.a.height); postPass(POST.blur, POST.a);
  const cu = POST.comp.uniforms;
  cu.tScene.value = POST.scene.texture; cu.tBloom.value = POST.a.texture; cu.uTime.value = t; cu.uHurt.value = hurt;
  postPass(POST.comp, null);
}
