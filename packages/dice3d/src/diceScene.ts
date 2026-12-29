import {
  ACESFilmicToneMapping,
  Color,
  CubeTextureLoader,
  DirectionalLight,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  Mesh,
  NoBlending,
  NoColorSpace,
  OneFactor,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RGBAFormat,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  ZeroFactor,
} from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { CopyShader } from "three/examples/jsm/shaders/CopyShader.js";
import { LEGACY_TO_METERS } from "./constants.js";
import type { DiceFactory, ScopedTextureCache } from "./diceFactory.js";

export interface SceneDimensions {
  width: number;
  height: number;
  margin?: { top: number; bottom: number; left: number; right: number };
}

export async function loadScopedEnvironment(
  renderer: WebGLRenderer,
  scene: Scene,
  resolveAssetUrl: (rel: string) => string,
  realisticLighting: boolean,
  ambiance: string,
  anisotropy = 4,
): Promise<ScopedTextureCache> {
  const cache: ScopedTextureCache = {};

  const loadFallbackCubemap = () => {
    const loader = new CubeTextureLoader();
    const faces = ["px.webp", "nx.webp", "py.webp", "ny.webp", "pz.webp", "nz.webp"].map((f) =>
      resolveAssetUrl(`textures/cubemap/${f}`),
    );
    const cube = loader.load(faces);
    cache.textureCube = cube;
    scene.environment = cube;
  };

  if (realisticLighting) {
    try {
      const res = await fetch(resolveAssetUrl("textures/pbr-maps.json"), { credentials: "include" });
      if (res.ok) {
        const manifest = (await res.json()) as {
          meta: { image: string; size: { w: number; h: number } };
          frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
        };
        const atlasW = manifest.meta.size.w;
        const atlasH = manifest.meta.size.h;
        const atlasTex = await new Promise<import("three").Texture>((resolve, reject) => {
          new TextureLoader().load(resolveAssetUrl(`textures/${manifest.meta.image}`), resolve, undefined, reject);
        });
        atlasTex.generateMipmaps = false;
        atlasTex.minFilter = LinearFilter;
        atlasTex.colorSpace = NoColorSpace;

        for (const [frameKey, frameData] of Object.entries(manifest.frames)) {
          const key = frameKey.replace(/\.webp$/, "");
          const { x, y, w, h } = frameData.frame;
          const clone = atlasTex.clone();
          clone.repeat.set(w / atlasW, h / atlasH);
          clone.offset.set(x / atlasW, (atlasH - y - h) / atlasH);
          clone.anisotropy = anisotropy;
          clone.needsUpdate = true;
          cache[key] = clone;
        }
      }
    } catch {
      // Non-fatal fallback
    }

    await new Promise<void>((resolve) => {
      const pmrem = new PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const hdrUrl = resolveAssetUrl(`textures/equirectangular/${ambiance || "foyer_1k"}.hdr`);
      new RGBELoader().setDataType(HalfFloatType).load(
        hdrUrl,
        (tex) => {
          const env = pmrem.fromEquirectangular(tex).texture;
          env.colorSpace = SRGBColorSpace;
          cache.textureCube = env;
          scene.environment = env;
          tex.dispose();
          pmrem.dispose();
          resolve();
        },
        undefined,
        () => {
          pmrem.dispose();
          loadFallbackCubemap();
          resolve();
        },
      );
    });
  } else {
    loadFallbackCubemap();
  }

  return cache;
}

export class DiceScene {
  renderer: WebGLRenderer | null = null;
  scene: Scene | null = null;
  camera: PerspectiveCamera | null = null;
  light: DirectionalLight | null = null;
  lightAmb: HemisphereLight | null = null;
  desk: Mesh | null = null;
  composer: EffectComposer | null = null;
  scopedTextureCache: ScopedTextureCache = {};
  anisotropy = 4;

  display = {
    currentWidth: 800,
    currentHeight: 600,
    containerWidth: 800 * LEGACY_TO_METERS,
    containerHeight: 600 * LEGACY_TO_METERS,
    innerWidth: 400 * LEGACY_TO_METERS,
    innerHeight: 300 * LEGACY_TO_METERS,
    aspect: 1,
    scale: 1,
    margin: { top: 0, bottom: 0, left: 0, right: 0 },
  };

  cameraHeight = { max: 1, close: 0.5, medium: 0.66, far: 1 };

  constructor(
    private readonly container: HTMLElement,
    private readonly diceFactory: DiceFactory,
    private readonly resolveAssetUrl: (rel: string) => string,
    private readonly postProcessing = false,
    private readonly bloom = false,
  ) {}

  async initialize(dimensions?: SceneDimensions): Promise<void> {
    this.scene = new Scene();
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if (this.diceFactory.realisticLighting) {
      this.renderer.toneMapping = ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
    }
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.anisotropy = Math.min(maxAniso, 16);
    this.renderer.shadowMap.enabled = this.diceFactory.shadows;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0.0);

    this.scopedTextureCache = await loadScopedEnvironment(
      this.renderer,
      this.scene,
      this.resolveAssetUrl,
      this.diceFactory.realisticLighting,
      this.diceFactory.ambiance,
      this.anisotropy,
    );
    this.diceFactory.initializeMaterials();

    this.container.appendChild(this.renderer.domElement);
    this.setScene(dimensions);
  }

  static diceScale({ width, height }: { width: number; height: number }, diceSize = 100): number {
    return ((Math.hypot(width, height) * LEGACY_TO_METERS) / 13) * (diceSize / 100);
  }

  setScene(dimensions?: SceneDimensions): void {
    if (!this.renderer || !this.scene) return;
    const w = dimensions?.width ?? (this.container.clientWidth || window.innerWidth);
    const h = dimensions?.height ?? (this.container.clientHeight || window.innerHeight);
    this.display.currentWidth = Math.max(100, w);
    this.display.currentHeight = Math.max(100, h);
    this.display.margin = dimensions?.margin ?? { top: 0, bottom: 0, left: 0, right: 0 };

    this.display.containerWidth = this.display.currentWidth * LEGACY_TO_METERS;
    this.display.containerHeight = this.display.currentHeight * LEGACY_TO_METERS;
    this.display.innerWidth =
      this.display.containerWidth - (this.display.margin.left + this.display.margin.right) * LEGACY_TO_METERS;
    this.display.innerHeight =
      this.display.containerHeight - (this.display.margin.top + this.display.margin.bottom) * LEGACY_TO_METERS;
    this.display.aspect = this.display.currentWidth / this.display.currentHeight;
    this.display.scale = DiceScene.diceScale({
      width: this.display.currentWidth,
      height: this.display.currentHeight,
    });

    this.renderer.setSize(this.display.currentWidth, this.display.currentHeight);

    const fov = 20;
    this.cameraHeight.max = this.display.containerHeight / Math.tan(((fov / 2) * Math.PI) / 180);
    this.cameraHeight.far = this.cameraHeight.max;
    this.cameraHeight.medium = this.cameraHeight.max / 1.5;
    this.cameraHeight.close = this.cameraHeight.max / 2;

    if (this.camera) this.scene.remove(this.camera);
    this.camera = new PerspectiveCamera(
      fov,
      this.display.currentWidth / this.display.currentHeight,
      0.01,
      this.cameraHeight.max * 1.4,
    );
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(0, this.cameraHeight.far, 0);
    this.camera.lookAt(new Vector3(0, 0, 0));

    const maxwidth = Math.max(this.display.containerWidth / 2, this.display.containerHeight / 2);
    if (this.light) this.scene.remove(this.light);
    if (this.lightAmb) this.scene.remove(this.lightAmb);

    const intensity = this.diceFactory.realisticLighting ? 0.35 : 0.7;
    const intensityAmb = this.diceFactory.realisticLighting ? 1.5 : 3.2;

    this.lightAmb = new HemisphereLight(0xf0f0f0, 0x080820, intensityAmb);
    this.scene.add(this.lightAmb);

    this.light = new DirectionalLight(0xffeedd, intensity);
    this.light.position.set(-this.display.containerWidth / 20, maxwidth * 2, -this.display.containerHeight / 20);
    this.light.target.position.set(0, 0, 0);
    this.light.castShadow = this.diceFactory.shadows;
    this.light.shadow.camera.up.set(0, 0, -1);
    this.light.shadow.camera.near = maxwidth / 10;
    this.light.shadow.camera.far = maxwidth * 5;
    const halfW = this.display.containerWidth / 2;
    const halfH = this.display.containerHeight / 2;
    this.light.shadow.camera.left = -halfW * 2;
    this.light.shadow.camera.right = halfW * 2;
    this.light.shadow.camera.top = halfH * 2;
    this.light.shadow.camera.bottom = -halfH * 2;
    this.light.shadow.bias = -0.00005;
    const mapSize = { high: 4096, medium: 2048, low: 1024 }[this.diceFactory.shadowQuality] ?? 1024;
    this.light.shadow.mapSize.set(mapSize, mapSize);
    this.scene.add(this.light);
    this.scene.add(this.light.target);

    if (this.desk) this.scene.remove(this.desk);
    const deskMat = new ShadowMaterial({ opacity: 0.38, depthWrite: false });
    this.desk = new Mesh(
      new PlaneGeometry(this.display.containerWidth * 2, this.display.containerHeight * 2),
      deskMat,
    );
    this.desk.rotation.x = -Math.PI / 2;
    this.desk.receiveShadow = this.diceFactory.shadows;
    this.scene.add(this.desk);

    if (this.postProcessing) {
      const rt = new WebGLRenderTarget(this.display.currentWidth, this.display.currentHeight, {
        type: HalfFloatType,
        format: RGBAFormat,
        samples: 4,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      const renderPass = new RenderPass(this.scene, this.camera);
      renderPass.clear = true;
      renderPass.clearColor = new Color(0x000000);
      renderPass.clearAlpha = 0;
      this.composer.addPass(renderPass);
      if (this.bloom) {
        const bloomPass = new UnrealBloomPass(
          new Vector2(this.display.currentWidth, this.display.currentHeight),
          0.35,
          0.4,
          0.85,
        );
        // Keep destination alpha untouched so additive bloom doesn't turn transparent canvas opaque black
        bloomPass.blendMaterial.blendSrcAlpha = ZeroFactor;
        bloomPass.blendMaterial.blendDstAlpha = OneFactor;
        this.composer.addPass(bloomPass);
      }
      const copyPass = new ShaderPass(CopyShader);
      copyPass.material.transparent = false;
      copyPass.material.blending = NoBlending;
      this.composer.addPass(copyPass);
    } else {
      this.composer = null;
    }
  }

  render(): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.renderer?.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
    this.composer?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }
}
