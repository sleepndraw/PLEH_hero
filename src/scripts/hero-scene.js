import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

// Stop the browser from restoring the previous scroll position on reload so the
// hero (and its pinned ScrollTrigger) always start from the top.
if (typeof history !== "undefined" && "scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}
if (typeof window !== "undefined") {
  const resetScroll = () => window.scrollTo(0, 0);
  resetScroll();
  window.addEventListener("load", () => {
    resetScroll();
    ScrollTrigger.refresh();
  });
}

const MODEL_URL = "/models/model.glb";
const DRACO_DECODER_PATH = "/draco/gltf/";

const TARGET_SIZE = 2.6; // world units the model is normalized to fit inside
const CAMERA_FOV = 30; // degrees, vertical field of view
const CAMERA_DISTANCE = 6.4; // fixed distance — change this directly to zoom in/out
const DRAG_SENSITIVITY = 0.0072;
const MAX_TILT = Math.PI / 6; // 30° — vertical tilt limit (matches the yaw limit)
const DRAG_DAMPING = 0.92; // velocity decay per frame once released
const ROTATION_LIMIT = Math.PI / 5; // 30° — max yaw offset either side of the initial rotation
const AUTO_ROTATE_SPEED = 0.6; // idle oscillation phase, radians / second
const INITIAL_ROTATION = { x: 0, y: -Math.PI / 2, z: 0 }; // — radians, Math.PI = 180°

const CENTER_Y = INITIAL_ROTATION.y; // yaw the idle oscillation pivots around
const MIN_Y = CENTER_Y - ROTATION_LIMIT;
const MAX_Y = CENTER_Y + ROTATION_LIMIT;

const GRADIENT_SMOOTHING = 0.08; // 0–1, lower = floatier/laggier follow, higher = snappier

console.log(INITIAL_ROTATION);

const reduceMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
).matches;

export function initHeroScene() {
  const canvas = document.querySelector("[data-hero-canvas]");
  const wrap = document.querySelector("[data-hero-canvas-wrap]");
  const stage = document.querySelector("[data-hero-stage]");
  const heading = document.querySelector("[data-hero-heading]");
  const heroSection = document.querySelector(".hero");
  const header = document.querySelector(".header");

  if (!canvas || !wrap || !stage) return;

  // The sticky header occupies flow space above the hero, so the stage's top sits
  // `header height` below the document top. Offsetting the pin start by that amount
  // makes the model pin immediately at scroll position 0 (no initial drift).
  const getHeaderHeight = () => (header ? header.offsetHeight : 0);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_DISTANCE);

  // Soft studio-style environment lighting so the satin/metallic material reads correctly.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
  keyLight.position.set(3, 4, 5);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbfe9e4, 0.5);
  fillLight.position.set(-4, -1, 3);
  scene.add(fillLight);

  const modelGroup = new THREE.Group();
  scene.add(modelGroup);

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_PATH);

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  let modelMesh = null;

  gltfLoader.load(
    MODEL_URL,
    (gltf) => {
      modelMesh = gltf.scene;

      const box = new THREE.Box3().setFromObject(modelMesh);
      const size = new THREE.Vector3();
      box.getSize(size);
      const center = new THREE.Vector3();
      box.getCenter(center);

      const maxDimension = Math.max(size.x, size.y, size.z) || 1;
      const scaleFactor = TARGET_SIZE / maxDimension;

      modelMesh.position.sub(center);
      modelMesh.scale.setScalar(scaleFactor);

      modelGroup.add(modelMesh);
      modelMesh.position.sub(center);
      modelMesh.scale.setScalar(scaleFactor);

      modelGroup.add(modelMesh);

      modelGroup.rotation.set(
        INITIAL_ROTATION.x,
        INITIAL_ROTATION.y,
        INITIAL_ROTATION.z,
      );

      wrap.classList.add("is-loaded");
      stage.dispatchEvent(new CustomEvent("hero-model-ready"));
    },
    undefined,
    (error) => {
      console.error("Failed to load hero model:", error);
    },
  );

  // ── Resize ────────────────────────────────────────────────────
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  // ── Drag-to-rotate ───────────────────────────────────────────
  let isDragging = false;
  let lastPointer = { x: 0, y: 0 };
  let velocity = { x: 0, y: 0 };
  let lastInteractionTime = 0;
  let activePointerId = null;

  function onPointerDown(event) {
    isDragging = true;
    activePointerId = event.pointerId;
    lastPointer = { x: event.clientX, y: event.clientY };
    velocity = { x: 0, y: 0 };
    autoRotating = false;
    wrap.setPointerCapture(event.pointerId);
    wrap.classList.add("is-dragging");
  }

  function onPointerMove(event) {
    if (!isDragging || event.pointerId !== activePointerId) return;

    const deltaX = event.clientX - lastPointer.x;
    const deltaY = event.clientY - lastPointer.y;
    lastPointer = { x: event.clientX, y: event.clientY };

    const rotY = deltaX * DRAG_SENSITIVITY;
    const rotX = deltaY * DRAG_SENSITIVITY;

    modelGroup.rotation.y = THREE.MathUtils.clamp(
      modelGroup.rotation.y + rotY,
      MIN_Y,
      MAX_Y,
    );
    modelGroup.rotation.x = THREE.MathUtils.clamp(
      modelGroup.rotation.x + rotX,
      -MAX_TILT,
      MAX_TILT,
    );

    velocity = { x: rotX, y: rotY };
    lastInteractionTime = performance.now();
  }

  function onPointerUp(event) {
    if (event.pointerId !== activePointerId) return;
    isDragging = false;
    activePointerId = null;
    wrap.classList.remove("is-dragging");
    console.log("modelGroup.rotation.y:", modelGroup.rotation.y);
  }

  wrap.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);

  // ── Scroll-linked scale + heading fade (bidirectional via scrub) ─
  // Smaller travel on phones so the heading doesn't fly off a short viewport.
  const isMobile = window.matchMedia(`(max-width: ${560}px)`).matches;
  const HEADING_RISE = isMobile ? -32 : -140;

  if (heading) {
    gsap.set(heading, { opacity: 0, y: HEADING_RISE, scale: 0.55 });
  }

  if (!reduceMotion) {
    const heroTimeline = gsap.timeline({
      scrollTrigger: {
        trigger: stage,
        start: () => `top top+=${getHeaderHeight()}`,
        end: "+=70%",
        scrub: 0.4,
        pin: true, // keeps the hero section fixed in the viewport while the animation plays
        pinSpacing: true, // GSAP inserts the extra scroll distance the pin consumes, so the next section is pushed down accordingly
        anticipatePin: 1,
      },
    });

    heroTimeline.to(
      modelGroup.scale,
      { x: 0.55, y: 0.55, z: 0.55, ease: "none" },
      0,
    );

    if (heading) {
      heroTimeline.to(heading, { opacity: 1, y: 0, scale: 1, ease: "none" }, 0);
    }
  } else if (heading) {
    // Respect reduced-motion: show end state without scroll-driven animation.
    gsap.set(heading, { opacity: 1, y: 0, scale:1 });
  }


// ── Interactive background gradient ─────────────────────────
  let targetGradient = { x: 50, y: 0 };
  let currentGradient = { x: 50, y: 0 };

  if (heroSection && !reduceMotion) {
    heroSection.addEventListener("pointermove", (event) => {
      const rect = heroSection.getBoundingClientRect();
      targetGradient.x = ((event.clientX - rect.left) / rect.width) * 100;
      targetGradient.y = ((event.clientY - rect.top) / rect.height) * 100;
    });

    heroSection.addEventListener("pointerleave", () => {
      // drift back to the default top-center position when the pointer leaves
      targetGradient = { x: 50, y: 0 };
    });
  }


  // ── Render loop ──────────────────────────────────────────────
  const clock = new THREE.Clock();
  let oscPhase = 0; // drives the idle yaw oscillation
  let autoRotating = false; // true while the idle oscillation owns the rotation

  function animate() {
    const delta = clock.getDelta();
    const now = performance.now();

    if (!isDragging) {
      // Inertial coast-down after release.
      if (Math.abs(velocity.x) > 0.0001 || Math.abs(velocity.y) > 0.0001) {
        autoRotating = false;
        modelGroup.rotation.y = THREE.MathUtils.clamp(
          modelGroup.rotation.y + velocity.y,
          MIN_Y,
          MAX_Y,
        );
        modelGroup.rotation.x = THREE.MathUtils.clamp(
          modelGroup.rotation.x + velocity.x,
          -MAX_TILT,
          MAX_TILT,
        );
        velocity.x *= DRAG_DAMPING;
        velocity.y *= DRAG_DAMPING;
      } else if (!reduceMotion && now - lastInteractionTime > 1400) {
        // Idle oscillation: ease back and forth between -30° and +30° of the
        // initial yaw. A sine drive gives natural ease-in/ease-out at each end.
        if (!autoRotating) {
          // Re-sync the phase to the current angle so resuming is seamless.
          const offset = THREE.MathUtils.clamp(
            (CENTER_Y - modelGroup.rotation.y) / ROTATION_LIMIT,
            -1,
            1,
          );
          oscPhase = Math.asin(offset);
          autoRotating = true;
        }
        oscPhase += AUTO_ROTATE_SPEED * delta;
        modelGroup.rotation.y = CENTER_Y - ROTATION_LIMIT * Math.sin(oscPhase);
      }
      if (heroSection && !reduceMotion) {
      currentGradient.x +=
        (targetGradient.x - currentGradient.x) * GRADIENT_SMOOTHING;
      currentGradient.y +=
        (targetGradient.y - currentGradient.y) * GRADIENT_SMOOTHING;
      heroSection.style.setProperty("--gx", `${currentGradient.x}%`);
      heroSection.style.setProperty("--gy", `${currentGradient.y}%`);
    }
    }

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  animate();
}
