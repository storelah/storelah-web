// The week in 3D on Sign in (Templates board v127 round 96, `r96Three`): three.js r170 on an expo-gl context. The
// week's spending stands as glossy bars on a soft white floor with a contact shadow, turning a few degrees; the food
// part of every bar (in Expenses' colour) lifts and lights with the loop (weekLoop.ts). One renderer, one scene;
// everything it makes is kept so dispose() frees it all.
//
// What differs from the board, because there is no DOM here: the renderer draws into the GLView's context through a
// stand-in canvas; the floor's shadow is a texture computed in JS (the board paints it on a 2D canvas); the bell sticker
// is a picture drawn once from the board (assets/images/sign-in-bell-sticker.png), not drawn here. The studio light the
// coats reflect (RoomEnvironment through PMREM) needs half-float render targets; where the context cannot draw into
// one, plain lights stand in for it.
import type { ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { HorizontalBlurShader } from "three/examples/jsm/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/examples/jsm/shaders/VerticalBlurShader.js";

import { SIGN_IN } from "@/ui/tokens";

import { WEEK } from "./WelcomePicture";
import { WEEK_LOOP, type WeekMoment } from "./weekLoop";

export type WeekScene = {
  /** Draws the loop at `t` ms (and presents the frame). */
  draw(t: number, k: WeekMoment): void;
  /** The view's size in points. */
  resize(width: number, height: number): void;
  dispose(): void;
};

type Disposable = { dispose(): void };

/** WebGL's own unpack settings (premultiply, colour-space conversion), which expo-gl leaves out with a log line. */
const WEBGL_ONLY_UNPACK = new Set([0x9241, 0x9243]);

/**
 * Whether the context can draw into a half-float texture (PMREM's targets): ES 3.0 needs EXT_color_buffer_half_float
 * for it, so ask the driver with a tiny framebuffer before three.js binds anything.
 */
function halfFloatTargets(gl: ExpoWebGLRenderingContext): boolean {
  // (a browser's WebGL 2 draws into float targets only once one of these is asked for; three.js asks for both too)
  gl.getExtension("EXT_color_buffer_float");
  gl.getExtension("EXT_color_buffer_half_float");
  const tex = gl.createTexture();
  const fb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  return ok;
}

/**
 * The shadow under the floor: a 128 square radial fade in the brand's deep shade, .55 at the middle, .22 at 55 % out,
 * clear at the edge (the board's 2D-canvas gradient, computed here).
 */
function shadowTexture(): THREE.DataTexture {
  const N = 128;
  const hex = new THREE.Color(SIGN_IN.shade).getHex(); // back in sRGB, as the canvas held it
  const rgb = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2);
      const a = d < 0.55 ? 0.55 + (0.22 - 0.55) * (d / 0.55) : d < 1 ? 0.22 * (1 - (d - 0.55) / 0.45) : 0;
      const i = (y * N + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Sets a shader's uniform (three.js uniforms are `{ value }` objects, not Reanimated shared values). */
function setUniform(m: THREE.ShaderMaterial, name: string, v: unknown) {
  // eslint-disable-next-line no-restricted-syntax -- a three.js uniform
  m.uniforms[name].value = v;
}

/**
 * Builds the scene on `gl` at `width` × `height` points and draws nothing yet. `blue` is Expenses' colour, the food's.
 * Throws if the context cannot take it; the caller keeps the still drawing then.
 */
export function createWeekScene(
  gl: ExpoWebGLRenderingContext,
  { width, height, pixelRatio, blue: blueHex }: { width: number; height: number; pixelRatio: number; blue: string },
): WeekScene {
  const keep: Disposable[] = [];
  const own = <T extends Disposable>(x: T): T => (keep.push(x), x);

  // expo-gl logs a line for WebGL's own unpack settings it does not know; three.js sets them on every upload.
  const pixelStorei = gl.pixelStorei.bind(gl);
  gl.pixelStorei = (pname: number, param: number | boolean) => {
    if (!WEBGL_ONLY_UNPACK.has(pname)) pixelStorei(pname, param);
  };
  const studio = halfFloatTargets(gl);

  // A stand-in canvas: three.js reads its size and listens for context loss on it; the GLView owns the real surface.
  const canvas = {
    width: gl.drawingBufferWidth,
    height: gl.drawingBufferHeight,
    clientHeight: gl.drawingBufferHeight,
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(new THREE.Color(0, 0, 0), 0);
  renderer.toneMapping = THREE.NeutralToneMapping; // Khronos PBR Neutral: the brand colours come out as themselves

  const blue = new THREE.Color(blueHex);
  const scene = new THREE.Scene();
  if (studio) {
    // a soft studio light to reflect in the glossy coats (three's RoomEnvironment through PMREM)
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const env = own(pm.fromScene(room, 0.04));
    room.dispose();
    pm.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.75;
  } else {
    // no half-float targets: the room's soft fill and a broad front light for the coats' sheen, in its place
    if (__DEV__) console.info("Sign in's 3D week: no half-float render targets here, so plain lights stand in");
    scene.add(new THREE.HemisphereLight(SIGN_IN.white, SIGN_IN.scene.bar, 0.75));
    const front = new THREE.DirectionalLight(SIGN_IN.white, 0.6);
    front.position.set(0, 2, 8);
    scene.add(front);
  }
  const key = new THREE.DirectionalLight(SIGN_IN.white, 1.7);
  key.position.set(-4, 8, 6);
  scene.add(key);
  const rimL = new THREE.DirectionalLight(SIGN_IN.scene.rimLight, 0.9);
  rimL.position.set(4, 3, -6);
  scene.add(rimL);
  scene.add(new THREE.HemisphereLight(SIGN_IN.white, SIGN_IN.scene.bounce, 0.8)); // the mesh's blue, bounced up
  const world = new THREE.Group();
  scene.add(world);

  // the floor: a soft white slab, and its shadow on the mesh
  const FW = 6.6,
    FD = 2.2,
    FH = 0.26,
    BW = 0.6,
    P = 0.86,
    H = 2.35,
    GAP = 0;
  const floor = new THREE.Mesh(
    own(new RoundedBoxGeometry(FW, FH, FD, 5, 0.13)),
    own(
      new THREE.MeshPhysicalMaterial({
        color: SIGN_IN.white,
        roughness: 0.55,
        clearcoat: 0.25,
        clearcoatRoughness: 0.3,
      }),
    ),
  );
  floor.position.y = -FH / 2;
  world.add(floor);
  const drop = new THREE.Mesh(
    own(new THREE.PlaneGeometry(FW * 1.3, FD * 2.1)),
    own(new THREE.MeshBasicMaterial({ map: own(shadowTexture()), transparent: true, depthWrite: false })),
  );
  drop.rotation.x = -Math.PI / 2;
  drop.position.y = -FH - 0.12;
  world.add(drop);

  // the bars: the rest of each day in white, its food on top in Expenses' blue
  const max = Math.max(...WEEK.food.map((f, i) => f + WEEK.rest[i]));
  const white = own(
    new THREE.MeshPhysicalMaterial({
      color: SIGN_IN.scene.bar,
      roughness: 0.42,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
    }),
  );
  const foodM = own(
    new THREE.MeshPhysicalMaterial({
      color: blue.clone(),
      roughness: 0.24,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      emissive: blue.clone(),
      emissiveIntensity: 0,
    }),
  );
  const pale = blue.clone().lerp(new THREE.Color(SIGN_IN.white), 0.5);
  const foods: THREE.Mesh[] = [];
  const home = new Map<THREE.Mesh, number>(); // each food part's place on its bar
  WEEK.food.forEach((f, i) => {
    const hr = (WEEK.rest[i] / max) * H,
      hf = (f / max) * H,
      x = (i - 3) * P;
    const r = new THREE.Mesh(own(new RoundedBoxGeometry(BW, hr, BW, 4, 0.12)), white);
    r.position.set(x, hr / 2, 0.15);
    world.add(r);
    const m = new THREE.Mesh(own(new RoundedBoxGeometry(BW, hf - GAP, BW, 4, 0.12)), foodM);
    m.position.set(x, hr + GAP + (hf - GAP) / 2, 0.15);
    home.set(m, m.position.y);
    world.add(m);
    foods.push(m);
  });

  // the contact shadow, as three's webgl_shadow_contact example: the bars' depth seen from the floor looking up, black
  // fading to clear with height, blurred twice, on a plane on the floor. The bars stand still, so it is drawn once.
  const PW = FW - 0.4,
    PD = FD - 0.3,
    CH = 0.7;
  const rt = own(new THREE.WebGLRenderTarget(1024, 320)),
    rtB = own(new THREE.WebGLRenderTarget(1024, 320));
  rt.texture.generateMipmaps = rtB.texture.generateMipmaps = false;
  const sg = new THREE.Group();
  sg.position.set(0, 0.004, 0.15);
  world.add(sg);
  const pg = own(new THREE.PlaneGeometry(PW, PD).rotateX(Math.PI / 2));
  const shadow = new THREE.Mesh(
    pg,
    own(new THREE.MeshBasicMaterial({ map: rt.texture, transparent: true, depthWrite: false, opacity: 0.85 })),
  );
  shadow.renderOrder = 1;
  shadow.scale.y = -1;
  sg.add(shadow);
  const blurP = new THREE.Mesh(pg);
  blurP.visible = false;
  sg.add(blurP);
  const sCam = new THREE.OrthographicCamera(-PW / 2, PW / 2, PD / 2, -PD / 2, 0, CH);
  sCam.rotation.x = Math.PI / 2;
  sg.add(sCam);
  const depth = own(new THREE.MeshDepthMaterial());
  const darkness = { value: 2.2 };
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.darkness = darkness;
    sh.fragmentShader = `uniform float darkness;\n${sh.fragmentShader.replace(
      "gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );",
      "gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );",
    )}`;
  };
  depth.depthTest = depth.depthWrite = false;
  const hb = own(new THREE.ShaderMaterial(HorizontalBlurShader)),
    vb = own(new THREE.ShaderMaterial(VerticalBlurShader));
  hb.depthTest = vb.depthTest = false;
  const blur = (a: number) => {
    blurP.visible = true;
    blurP.material = hb;
    setUniform(hb, "tDiffuse", rt.texture);
    setUniform(hb, "h", (a / 256) * (2.5 / PW));
    renderer.setRenderTarget(rtB);
    renderer.render(blurP, sCam);
    blurP.material = vb;
    setUniform(vb, "tDiffuse", rtB.texture);
    setUniform(vb, "v", (a / 256) * (2.5 / PD));
    renderer.setRenderTarget(rt);
    renderer.render(blurP, sCam);
    blurP.visible = false;
  };
  shadow.visible = false;
  scene.overrideMaterial = depth;
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, sCam);
  scene.overrideMaterial = null;
  blur(3.5);
  blur(1.4);
  renderer.setRenderTarget(null);
  shadow.visible = true;

  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 80);
  let cw = 0,
    ch = 0;
  const resize = (w: number, h: number) => {
    if (!w || !h || (w === cw && h === ch)) return;
    cw = w;
    ch = h;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    const tv = Math.tan((cam.fov * Math.PI) / 360),
      d = Math.max(3.75 / (tv * cam.aspect), 1.75 / tv);
    cam.position.set(0, d * 0.5, d);
    cam.lookAt(0, 0.85, 0);
    cam.updateProjectionMatrix();
  };
  resize(width, height);

  return {
    draw(t, k) {
      world.rotation.y = 0.05 * Math.sin((t / WEEK_LOOP) * Math.PI * 2);
      // a bump per day, staggered: up about 5 points and back down onto the bar (0 at both ends, so the hold has no gap)
      foods.forEach((m, i) => {
        m.position.y = (home.get(m) ?? 0) + 0.1 * Math.sin(Math.PI * Math.min(1, Math.max(0, k.lift * 1.6 - i * 0.1)));
      });
      foodM.color.copy(pale).lerp(blue, k.lit);
      foodM.emissiveIntensity = 0.14 * k.lit;
      renderer.render(scene, cam);
      gl.endFrameEXP();
    },
    resize,
    dispose() {
      for (const x of keep) x.dispose();
      scene.environment = null;
      renderer.dispose();
      gl.pixelStorei = pixelStorei;
    },
  };
}
