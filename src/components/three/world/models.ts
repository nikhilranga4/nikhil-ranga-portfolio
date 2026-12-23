import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** One material's worth of a model: every mesh that uses it, merged, so it is one instanced draw */
export interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
}

export interface Model {
  parts: Part[];
  /** Size after fitting: x, z, y */
  width: number;
  length: number;
  height: number;
}

export interface Fit {
  /** Turn about y so the front faces +z */
  yaw: number;
  /** Target size along `axis` */
  size: number;
  axis: "x" | "z";
  /** Material that takes the per-instance tint (painted white, so the tint is the colour) */
  paint?: string;
  /** Cheaper matte material (buildings), instead of the reflective one (vehicles) */
  matte?: boolean;
}

/** Plain float copy of an attribute (the models are a mix of packed formats, which can't be merged) */
function floats(src: THREE.BufferGeometry, name: string, size: number) {
  const a = src.getAttribute(name);
  const arr = new Float32Array(src.getAttribute("position").count * size);
  // getComponent per value took most of the build; plain float data (all but a few) is copied directly
  const inter = a as THREE.InterleavedBufferAttribute | undefined;
  const data = inter?.isInterleavedBufferAttribute ? inter.data.array : a?.array;
  if (a && data instanceof Float32Array && !a.normalized && a.itemSize === size) {
    const stride = inter!.isInterleavedBufferAttribute ? inter!.data.stride : size;
    const offset = inter!.isInterleavedBufferAttribute ? inter!.offset : 0;
    for (let i = 0, at = offset; i < a.count; i++, at += stride) for (let c = 0; c < size; c++) arr[i * size + c] = data[at + c];
  } else if (a) for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) arr[i * size + c] = a.getComponent(i, c);
  return new THREE.BufferAttribute(arr, size);
}

/** At night every surface glows faintly in its own colours (set `emissiveIntensity`) */
function material(src: THREE.MeshStandardMaterial, fit: Fit) {
  const glass = /glass/i.test(src.name);
  const painted = src.name === fit.paint;
  const color = glass ? new THREE.Color("#0e151b") : painted ? new THREE.Color(1, 1, 1) : src.color.clone();
  const map = glass ? null : src.map;
  const shared = { name: src.name, color, map, side: THREE.DoubleSide, alphaTest: src.transparent && map ? 0.5 : 0, emissiveMap: map, emissive: map ? new THREE.Color(1, 1, 1) : color.clone(), emissiveIntensity: 0 };
  return fit.matte
    ? new THREE.MeshLambertMaterial(shared)
    : new THREE.MeshStandardMaterial({ ...shared, roughness: glass ? 0.1 : THREE.MathUtils.clamp(src.roughness, 0.3, 1), metalness: glass ? 0.6 : Math.min(src.metalness, 0.4) });
}

/** A downloaded glTF scene, turned, scaled, stood on the ground at the origin and split by material */
export function buildModel(scene: THREE.Object3D, fit: Fit): Model {
  scene.updateMatrixWorld(true);
  const groups = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  const turn = new THREE.Matrix4();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    // Baked-in fake ground shadow (we draw our own)
    if (mat.name === "Shadow") return;
    const src = mesh.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", floats(src, "position", 3));
    g.setAttribute("normal", floats(src, "normal", 3));
    g.setAttribute("uv", floats(src, "uv", 2));
    g.setIndex(new THREE.BufferAttribute(src.index ? new Uint32Array(src.index.array) : Uint32Array.from({ length: src.getAttribute("position").count }, (_, i) => i), 1));
    if (!src.getAttribute("normal")) g.computeVertexNormals();
    g.applyMatrix4(turn.makeRotationY(fit.yaw).multiply(mesh.matrixWorld));
    groups.set(mat, [...(groups.get(mat) ?? []), g]);
  });

  const box = new THREE.Box3();
  const merged = [...groups].map(([mat, list]) => {
    const geometry = mergeGeometries(list)!;
    list.forEach((g) => g.dispose());
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
    return { geometry, material: material(mat, fit) };
  });
  const size = box.getSize(new THREE.Vector3());
  const k = fit.size / size[fit.axis];
  const centre = box.getCenter(new THREE.Vector3());
  for (const { geometry } of merged) {
    geometry.translate(-centre.x, -box.min.y, -centre.z).scale(k, k, k);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { parts: merged, width: size.x * k, length: size.z * k, height: size.y * k };
}

export function disposeModels(models: Record<string, Model>) {
  for (const model of Object.values(models))
    for (const part of model.parts) {
      part.geometry.dispose();
      part.material.dispose();
    }
}
