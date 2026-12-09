"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { AvatarZone } from "./ThreePanelColourView";

interface HairAvatarProps {
  roots: string;
  mids: string;
  ends: string;
  onSelectZone: (zone: AvatarZone) => void;
}

export function HairAvatar({ roots, mids, ends, onSelectZone }: HairAvatarProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<((x: number, y: number) => AvatarZone | undefined) | null>(null);
  const renderRef = useRef<(() => void) | null>(null);
  const palette = useRef(new THREE.Matrix3());
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    const shades = [roots, mids, ends].map((hex) => new THREE.Color(hex));
    palette.current.fromArray(shades.flatMap((color) => color.toArray()));
    renderRef.current?.();
  }, [roots, mids, ends]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      setStatus("unavailable");
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera();
    camera.position.set(0.43, 1.43, -1.15);
    camera.lookAt(0, 1.30, 0);

    scene.add(new THREE.HemisphereLight(0xfff9f1, 0xada4a0, 1.9));
    const key = new THREE.DirectionalLight(0xfffbf8, 2.0);
    key.position.set(-0.55, 1.95, -0.55);
    scene.add(key);

    const render = () => renderer.render(scene, camera);
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host;
      if (!width || !height) return;
      const halfHeight = Math.max(0.40, 0.17 * height / width);
      const halfWidth = halfHeight * width / height;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.near = 0.01;
      camera.far = 5;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      render();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    renderRef.current = render;

    let disposed = false;
    const disposeModel = (model: THREE.Object3D) => {
      model.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const material = object.material as THREE.MeshStandardMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
    };

    const raycaster = new THREE.Raycaster();
    new GLTFLoader().load("/hair/makehuman-long.glb", ({ scene: hair }) => {
      if (disposed) {
        disposeModel(hair);
        return;
      }
      const mesh = hair.getObjectByName("Hair_long01") as THREE.Mesh<
        THREE.BufferGeometry, THREE.MeshStandardMaterial
      > | undefined;
      if (!mesh) {
        disposeModel(hair);
        setStatus("unavailable");
        return;
      }

      // Use the same mesh-height thresholds for tinting and pointer selection.
      const rootLine = 1.52;
      const tipLine = 1.15;
      mesh.material.roughness = 0.76;
      mesh.material.onBeforeCompile = (shader) => {
        shader.uniforms.hairPalette = { value: palette.current };
        shader.vertexShader = "varying float hairHeight;\n" + shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nhairHeight = position.y;",
        );
        shader.fragmentShader = "uniform mat3 hairPalette;\nvarying float hairHeight;\n"
          + shader.fragmentShader.replace("#include <map_fragment>", `
            #include <map_fragment>
            vec3 hairTint = mix(hairPalette[2], hairPalette[1],
              smoothstep(${tipLine - 0.045}, ${tipLine + 0.045}, hairHeight));
            hairTint = mix(hairTint, hairPalette[0],
              smoothstep(${rootLine - 0.035}, ${rootLine + 0.035}, hairHeight));
            diffuseColor.rgb = hairTint * mix(0.42, 1.08, diffuseColor.r);
          `);
      };

      scene.add(hair);
      resize();
      pickRef.current = (x, y) => {
        const rect = host.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2(
          2 * (x - rect.left) / rect.width - 1,
          1 - 2 * (y - rect.top) / rect.height,
        ), camera);
        const hit = raycaster.intersectObject(mesh)[0];
        if (!hit) return;
        const { y: height } = mesh.worldToLocal(hit.point);
        return height >= rootLine ? "ROOTS" : height >= tipLine ? "MID_LENGTHS" : "ENDS";
      };
      setStatus("ready");
    }, undefined, () => {
      if (!disposed) setStatus("unavailable");
    });

    return () => {
      disposed = true;
      observer.disconnect();
      renderRef.current = null;
      pickRef.current = null;
      disposeModel(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div className="relative h-64 overflow-hidden rounded-2xl border border-neutral-800 bg-[radial-gradient(ellipse_at_center,#343033,#151415_75%)]">
      <div
        ref={hostRef}
        className={`absolute inset-0 ${status === "ready" ? "cursor-pointer" : ""}`}
        onClick={(event) => {
          const zone = pickRef.current?.(event.clientX, event.clientY);
          if (zone) onSelectZone(zone);
        }}
      />
      {status !== "ready" && (
        <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center p-4 text-center text-xs text-neutral-300">
          {status === "loading" ? "Loading 3D hair…" : "3D preview unavailable. Select a zone below."}
        </p>
      )}
    </div>
  );
}
