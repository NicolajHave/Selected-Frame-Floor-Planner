import * as THREE from 'three';

/** Set to `on` or `off` in the browser's storage to decide it oneself (the tests do). */
const STORAGE_KEY = 'sf-planner:surroundings';

/** A machine that draws 3D in software names its renderer one of these. */
const IN_SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let decided: boolean | null = null;

/**
 * Whether the 3D view gets surroundings to reflect (below). They cost next
 * to nothing on a graphics card, but a machine that draws 3D in software —
 * a remote desktop, a test runner — takes more than twice as long over
 * every picture with them. There the shop is lit plainly, as it was before
 * there were any, and metals are toned down to match (see `withoutSurroundings`).
 */
export function hasSurroundings(): boolean {
  if (decided !== null) return decided;
  if (typeof document === 'undefined') return false;
  try {
    const asked = window.localStorage.getItem(STORAGE_KEY);
    if (asked === 'on' || asked === 'off') return (decided = asked === 'on');
  } catch {
    // No storage: go by the machine.
  }
  let fast = false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      fast = !IN_SOFTWARE.test(renderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    fast = false;
  }
  return (decided = fast);
}

/** How strongly the surroundings light the shop: with the sun, about what a white room gives. */
export const SURROUNDINGS = 0.33;

/**
 * What steel and lacquer reflect: a shop of nothing but light. Panels of
 * lamps in the ceiling, pale walls and a light floor, all of them glowing
 * rather than lit, so the picture does not depend on where the room lies.
 * It is also the fill light: every surface is lit by it from all sides.
 */
export function shopOfLight(): THREE.Scene {
  const scene = new THREE.Scene();
  const glow = (strength: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(strength), side: THREE.BackSide });
  const wall = glow(1);
  // Seen from 2 m up in the middle: the ceiling fills everything above 27° or so,
  // which is where a table top or a shelf looks when it is seen from above.
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 7, 20), [wall, wall, glow(0.9), glow(0.8), wall, wall]);
  room.position.y = 1.5;
  scene.add(room);
  // The lamps: what a lacquered top shows as lights, and brushed steel as a soft sheen.
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(5) });
  for (const x of [-5.5, 0, 5.5]) {
    for (const z of [-5.5, 0, 5.5]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 2.2), lamp);
      panel.position.set(x, 4.95, z);
      scene.add(panel);
    }
  }
  return scene;
}

/** A metal with nothing to reflect is black: this much metal still shows its own colour in plain light. */
const PLAIN_METAL = 0.3;

/**
 * A model's materials for a view without surroundings: the metals toned
 * down until they show their colour by the lamps alone. The models' own
 * materials are shared by every view, and every view on a machine is of
 * the same kind, so they are changed in place, once.
 */
export function withoutSurroundings(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat()) {
      if (m instanceof THREE.MeshStandardMaterial && m.metalness > PLAIN_METAL) m.metalness = PLAIN_METAL;
    }
  });
}
