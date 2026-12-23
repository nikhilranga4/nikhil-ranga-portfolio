import * as THREE from "three";

/**
 * Baked light for the room's static surfaces: soft shadows under the furniture and the spill from
 * the screens, window and lamp, ray-cast once into small textures. Costs nothing per frame.
 */

type V = [number, number, number];
/** Axis-aligned box that blocks light: [min, max] */
export type Box = [V, V];
/** A glowing patch: sample points are spread over centre ± u ± v */
export interface Emitter {
  at: V;
  u?: V;
  v?: V;
  color: string;
  power: number;
}

/** A flat surface as PlaneGeometry lays it out: centre, the half-edges along +u and +v, its normal. */
export interface Surface {
  at: V;
  u: V;
  v: V;
  n: V;
}

function blocked(o: V, d: V, boxes: Box[]) {
  return boxes.some(([min, max]) => {
    let near = 0.02;
    let far = 0.98;
    for (let a = 0; a < 3; a++) {
      const t0 = (min[a] - o[a]) / (d[a] || 1e-9);
      const t1 = (max[a] - o[a]) / (d[a] || 1e-9);
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    return near < far;
  });
}

export function bake(s: Surface, emitters: Emitter[], boxes: Box[], ambient: string, size = 64) {
  const lights = emitters.flatMap((e) => {
    const color = new THREE.Color(e.color).multiplyScalar(e.power / 4);
    return [-0.6, 0.6].flatMap((a) =>
      [-0.6, 0.6].map((b) => ({ p: [0, 1, 2].map((i) => e.at[i] + (e.u?.[i] ?? 0) * a + (e.v?.[i] ?? 0) * b) as V, color }))
    );
  });
  const base = new THREE.Color(ambient);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fu = ((x + 0.5) / size) * 2 - 1;
      const fv = ((y + 0.5) / size) * 2 - 1;
      const o = [0, 1, 2].map((i) => s.at[i] + s.u[i] * fu + s.v[i] * fv + s.n[i] * 0.005) as V;
      // Corners collect less bounced light
      const edge = Math.min(1, (1 - Math.abs(fu)) * 2.5 + 0.45) * Math.min(1, (1 - Math.abs(fv)) * 2.5 + 0.45);
      let r = base.r * edge;
      let g = base.g * edge;
      let b = base.b * edge;
      for (const { p, color } of lights) {
        const d: V = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
        const len = Math.hypot(...d);
        const cos = (d[0] * s.n[0] + d[1] * s.n[1] + d[2] * s.n[2]) / len;
        if (cos <= 0 || blocked(o, d, boxes)) continue;
        const k = cos / (1 + len * len);
        r += color.r * k;
        g += color.g * k;
        b += color.b * k;
      }
      // A little noise hides banding in the dark gradients
      const n = ((x * 37 + y * 91) % 7) / 7 - 0.5;
      data.set([Math.min(255, r * 255 + n), Math.min(255, g * 255 + n), Math.min(255, b * 255 + n), 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** What glossy things in the room reflect: its own lights, seen from the middle of the floor space. */
export function reflections(gl: THREE.WebGLRenderer, emitters: Emitter[], centre: V) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0a1214");
  const geometry = new THREE.PlaneGeometry(1, 1);
  for (const e of emitters) {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(e.color).multiplyScalar(e.power), side: THREE.DoubleSide });
    const panel = new THREE.Mesh(geometry, material);
    panel.position.set(e.at[0] - centre[0], e.at[1] - centre[1], e.at[2] - centre[2]);
    const size = (half?: V) => Math.max(0.15, half ? Math.hypot(...half) * 2 : 0);
    panel.lookAt(0, 0, 0);
    // The ceiling coves are long thin strips running front to back
    if (e.v?.[2]) {
      panel.rotation.set(0, Math.PI / 2, 0);
      panel.scale.set(size(e.v), 0.08, 1);
    } else panel.scale.set(size(e.u), size(e.v), 1);
    scene.add(panel);
  }
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  geometry.dispose();
  scene.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
  return target;
}
