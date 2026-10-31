"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";
import { PoweredByBkg } from "@/components/auth/PoweredByBkg";
import { cn } from "@/lib/utils";

const VERTEX_SHADER_FLAT = /* glsl */ `
  uniform ViewData {
    mat4 projectionMatrix;
    mat4 viewMatrix;
  };

  uniform mat4 modelMatrix;
  uniform mat3 normalMatrix;

  in vec3 position;
  in vec3 normal;

  out vec3 vPositionEye;
  out vec3 vNormalEye;

  void main() {
    vec4 vertexPositionEye = viewMatrix * modelMatrix * vec4(position, 1.0);
    vPositionEye = vertexPositionEye.xyz;
    vNormalEye = normalMatrix * normal;
    gl_Position = projectionMatrix * vertexPositionEye;
  }
`;

const FRAGMENT_SHADER_FLAT = /* glsl */ `
  precision highp float;

  vec4 LinearTosRGB(in vec4 value) {
    return vec4(
      mix(
        pow(value.rgb, vec3(0.41666)) * 1.055 - vec3(0.055),
        value.rgb * 12.92,
        vec3(lessThanEqual(value.rgb, vec3(0.0031308)))
      ),
      value.a
    );
  }

  uniform LightingData {
    vec3 position;
    vec3 ambientColor;
    vec3 diffuseColor;
    vec3 specularColor;
    float shininess;
  } Light;

  uniform vec3 color;

  in vec3 vPositionEye;
  in vec3 vNormalEye;

  out vec4 fragColor;

  void main() {
    vec3 l = normalize(Light.position - vPositionEye);
    vec3 n = normalize(vNormalEye);
    vec3 e = -normalize(vPositionEye);
    vec3 r = normalize(reflect(-l, n));

    float diffuseLightWeighting = max(dot(n, l), 0.0);
    float specularLightWeighting = max(dot(r, e), 0.0);
    specularLightWeighting = pow(specularLightWeighting, Light.shininess);

    vec3 lightWeighting =
      Light.ambientColor +
      Light.diffuseColor * diffuseLightWeighting +
      Light.specularColor * specularLightWeighting;

    fragColor = vec4(color.rgb * lightWeighting.rgb, 1.0);
    fragColor = LinearTosRGB(fragColor);
  }
`;

const VERTEX_SHADER_MAPPED = /* glsl */ `
  layout(std140) uniform ViewData {
    mat4 projectionMatrix;
    mat4 viewMatrix;
  };

  uniform mat4 modelMatrix;
  uniform mat3 normalMatrix;

  in vec3 position;
  in vec3 normal;
  in vec2 uv;

  out vec3 vPositionEye;
  out vec3 vNormalEye;
  out vec2 vUv;

  void main() {
    vec4 vertexPositionEye = viewMatrix * modelMatrix * vec4(position, 1.0);
    vPositionEye = vertexPositionEye.xyz;
    vNormalEye = normalMatrix * normal;
    vUv = uv;
    gl_Position = projectionMatrix * vertexPositionEye;
  }
`;

const FRAGMENT_SHADER_MAPPED = /* glsl */ `
  precision highp float;

  vec4 LinearTosRGB(in vec4 value) {
    return vec4(
      mix(
        pow(value.rgb, vec3(0.41666)) * 1.055 - vec3(0.055),
        value.rgb * 12.92,
        vec3(lessThanEqual(value.rgb, vec3(0.0031308)))
      ),
      value.a
    );
  }

  uniform sampler2D diffuseMap;

  in vec2 vUv;
  in vec3 vPositionEye;
  in vec3 vNormalEye;
  out vec4 fragColor;

  uniform LightingData {
    vec3 position;
    vec3 ambientColor;
    vec3 diffuseColor;
    vec3 specularColor;
    float shininess;
  } Light;

  void main() {
    vec3 l = normalize(Light.position - vPositionEye);
    vec3 n = normalize(vNormalEye);
    vec3 e = -normalize(vPositionEye);
    vec3 r = normalize(reflect(-l, n));

    float diffuseLightWeighting = max(dot(n, l), 0.0);
    float specularLightWeighting = max(dot(r, e), 0.0);
    specularLightWeighting = pow(specularLightWeighting, Light.shininess);

    vec3 lightWeighting =
      Light.ambientColor +
      Light.diffuseColor * diffuseLightWeighting +
      Light.specularColor * specularLightWeighting;

    fragColor = vec4(texture(diffuseMap, vUv).rgb * lightWeighting.rgb, 1.0);
    fragColor = LinearTosRGB(fragColor);
  }
`;

/** Procedural crate-style map so we don't depend on three.js example textures. */
function createCrateTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#8a6a42";
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "#5c4528";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, size - 16, size - 16);
  ctx.beginPath();
  ctx.moveTo(8, 8);
  ctx.lineTo(size - 8, size - 8);
  ctx.moveTo(size - 8, 8);
  ctx.lineTo(8, size - 8);
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.08)";
  for (let i = 0; i < 40; i++) {
    ctx.fillRect(
      Math.random() * size,
      Math.random() * size,
      2 + Math.random() * 3,
      1,
    );
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Auth WebGL background — Uniform Buffer Objects demo (rotating solids).
 * Adapted from three.js webgl_ubo; respects prefers-reduced-motion.
 */
export function AuthDotsBackground({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let active = true;
    let renderer: THREE.WebGLRenderer | null = null;
    let texture: THREE.CanvasTexture | null = null;
    let geometry1: THREE.TetrahedronGeometry | null = null;
    let geometry2: THREE.BoxGeometry | null = null;
    let material1: THREE.RawShaderMaterial | null = null;
    let material2: THREE.RawShaderMaterial | null = null;
    let removeResize: (() => void) | null = null;
    const disposableMaterials: THREE.RawShaderMaterial[] = [];

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const width = () => window.innerWidth;
    const height = () => Math.max(window.innerHeight, 1);

    const camera = new THREE.PerspectiveCamera(
      45,
      width() / height(),
      0.1,
      100,
    );
    camera.position.set(0, 0, 25);

    const scene = new THREE.Scene();
    camera.lookAt(scene.position);

    const timer = new THREE.Timer();
    timer.connect(document);

    geometry1 = new THREE.TetrahedronGeometry();
    geometry2 = new THREE.BoxGeometry();
    texture = createCrateTexture();

    const cameraUniformsGroup = new THREE.UniformsGroup();
    cameraUniformsGroup.setName("ViewData");
    cameraUniformsGroup.add(new THREE.Uniform(camera.projectionMatrix));
    cameraUniformsGroup.add(new THREE.Uniform(camera.matrixWorldInverse));

    const lightingUniformsGroup = new THREE.UniformsGroup();
    lightingUniformsGroup.setName("LightingData");
    lightingUniformsGroup.add(new THREE.Uniform(new THREE.Vector3(0, 0, 10)));
    lightingUniformsGroup.add(new THREE.Uniform(new THREE.Color(0x7c7c7c)));
    lightingUniformsGroup.add(new THREE.Uniform(new THREE.Color(0xd5d5d5)));
    lightingUniformsGroup.add(new THREE.Uniform(new THREE.Color(0xe7e7e7)));
    lightingUniformsGroup.add(new THREE.Uniform(64));

    material1 = new THREE.RawShaderMaterial({
      uniforms: {
        modelMatrix: { value: null },
        normalMatrix: { value: null },
        color: { value: null },
      },
      vertexShader: VERTEX_SHADER_FLAT,
      fragmentShader: FRAGMENT_SHADER_FLAT,
      glslVersion: THREE.GLSL3,
    });

    material2 = new THREE.RawShaderMaterial({
      uniforms: {
        modelMatrix: { value: null },
        normalMatrix: { value: null },
        diffuseMap: { value: null },
      },
      vertexShader: VERTEX_SHADER_MAPPED,
      fragmentShader: FRAGMENT_SHADER_MAPPED,
      glslVersion: THREE.GLSL3,
    });

    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    const meshCount = isMobile ? 48 : 120;
    for (let i = 0; i < meshCount; i++) {
      let mesh: THREE.Mesh;

      if (i % 2 === 0) {
        const mat = material1.clone();
        disposableMaterials.push(mat);
        mesh = new THREE.Mesh(geometry1, mat);
        mat.uniformsGroups = [cameraUniformsGroup, lightingUniformsGroup];
        mat.uniforms.modelMatrix!.value = mesh.matrixWorld;
        mat.uniforms.normalMatrix!.value = mesh.normalMatrix;
        mat.uniforms.color!.value = new THREE.Color(0xffffff * Math.random());
      } else {
        const mat = material2.clone();
        disposableMaterials.push(mat);
        mesh = new THREE.Mesh(geometry2, mat);
        mat.uniformsGroups = [cameraUniformsGroup, lightingUniformsGroup];
        mat.uniforms.modelMatrix!.value = mesh.matrixWorld;
        mat.uniforms.normalMatrix!.value = mesh.normalMatrix;
        mat.uniforms.diffuseMap!.value = texture;
      }

      scene.add(mesh);

      const s = 1 + Math.random() * 0.5;
      mesh.scale.set(s, s, s);
      mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );
      mesh.position.set(
        Math.random() * 40 - 20,
        Math.random() * 40 - 20,
        Math.random() * 20 - 10,
      );
    }

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "low-power",
    });
    renderer.setClearColor(0x000000, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width(), height());

    const handleResize = () => {
      if (!renderer) return;
      camera.aspect = width() / height();
      camera.updateProjectionMatrix();
      renderer.setSize(width(), height());
    };
    window.addEventListener("resize", handleResize);
    removeResize = () => window.removeEventListener("resize", handleResize);

    const animate = () => {
      if (!active || !renderer) return;

      timer.update();
      const delta = reduceMotion ? 0 : timer.getDelta();

      if (!reduceMotion) {
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            child.rotation.x += delta * 0.5;
            child.rotation.y += delta * 0.3;
          }
        });
      }

      renderer.render(scene, camera);
    };

    if (reduceMotion) {
      animate();
    } else {
      renderer.setAnimationLoop(animate);
    }

    return () => {
      active = false;
      removeResize?.();
      renderer?.setAnimationLoop(null);
      timer.dispose();

      for (const mat of disposableMaterials) {
        mat.dispose();
      }
      material1?.dispose();
      material2?.dispose();
      geometry1?.dispose();
      geometry2?.dispose();
      texture?.dispose();
      renderer?.dispose();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-0 z-0 h-full w-full",
        className,
      )}
    />
  );
}

/** Soft center vignette — stronger on mobile (no card chrome). */
export function AuthVignette({ className }: { className?: string }) {
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none fixed inset-0 z-[1] md:hidden",
          className,
        )}
        style={
          {
            background:
              "linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.72) 40%, rgba(0,0,0,0.88) 100%)",
          } satisfies CSSProperties
        }
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none fixed inset-0 z-[1] hidden md:block",
          className,
        )}
        style={
          {
            background:
              "radial-gradient(circle at center, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.35) 45%, rgba(0,0,0,0.15) 100%)",
          } satisfies CSSProperties
        }
      />
    </>
  );
}

const CARD_DESKTOP_FRAME =
  "md:max-h-[min(100dvh-3rem,42rem)] md:max-w-[440px] md:flex-none md:items-center md:overflow-y-auto md:border md:border-[#222] md:bg-[#121212]/95 md:px-8 md:py-7 md:pt-7 md:text-center md:shadow-[0_10px_40px_rgba(0,0,0,0.8)] md:backdrop-blur-sm lg:max-w-[460px]";

type ModernAuthSheetCardProps = {
  /** Brand block shown in the open area above the sheet on mobile. */
  header: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * Mobile: brand pinned at a fixed offset in the upper area (so it does not
 * move when the sheet height changes between pages), every input and action
 * in one bottom sheet within thumb reach. md+: a framed, centred card.
 */
export function ModernAuthSheetCard({
  header,
  children,
  className,
}: ModernAuthSheetCardProps) {
  return (
    <div
      className={cn(
        "relative z-[2] flex w-full max-w-none flex-1 flex-col items-stretch overflow-y-auto text-left",
        CARD_DESKTOP_FRAME,
        className,
      )}
    >
      <div className="flex flex-col items-center px-5 pb-8 pt-[max(calc(env(safe-area-inset-top)+2rem),12vh)] md:w-full md:p-0">
        {header}
      </div>
      <div aria-hidden className="flex-1 md:hidden" />
      <div className="rounded-t-[1.75rem] border-t border-white/10 bg-[#0e0e0e]/95 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-7 shadow-[0_-24px_60px_rgba(0,0,0,0.65)] backdrop-blur-md md:w-full md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none">
        {children}
        <PoweredByBkg className="mt-6 md:hidden" />
      </div>
    </div>
  );
}
