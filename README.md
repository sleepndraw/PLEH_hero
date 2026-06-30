# We Are PLEH — Hero Boilerplate

Astro + Three.js + Sass hero section with a draggable, scroll-reactive 3D model.

## Stack
- **Astro** — static site shell
- **Three.js** — WebGL scene (GLTFLoader + DRACOLoader)
- **GSAP / ScrollTrigger** — scroll-scrubbed, bidirectional animation
- **Sass** — component-scoped styles
- **Asta Sans** (Google Fonts) — typography

## Setup
```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # outputs to dist/
npm run preview
```

## What's included
- `src/layouts/Layout.astro` — HTML shell, Google Fonts (Asta Sans) link, global styles
- `src/components/Header.astro` + `header.scss` — header with the transparent logo (`/public/images/logo.png`) and nav, matches the reference screenshots
- `src/components/Hero.astro` + `hero.scss` — hero markup: canvas wrapper, scroll-down hint, fading heading
- `src/scripts/hero-scene.js` — all Three.js + GSAP logic:
  - Loads `/public/models/model.glb` (Draco-compressed, see below) via `GLTFLoader` + `DRACOLoader`
  - Auto-centers/normalizes the model regardless of its native bounding box
  - Studio environment lighting (`RoomEnvironment` + `PMREMGenerator`) so the satin/metallic material reads correctly without needing an external HDRI
  - **Drag-to-rotate**: pointer events drive `modelGroup.rotation`, with inertial coast-down after release and a subtle idle auto-spin once the model has settled (paused while dragging, disabled under `prefers-reduced-motion`)
  - **Scroll-linked scale + fade**: a single GSAP `ScrollTrigger` with `scrub` ties the model's scale (1 → 0.55) and the heading's opacity/translate (0 → 1) to scroll position inside the hero — `scrub` makes this automatically reversible, so scrolling back up restores both the model size and the heading's hidden state
  - Respects `prefers-reduced-motion`: skips idle spin and the scroll scrub, showing the settled end state instead

## The 3D model
- Source file was 42.8 MB. It's been run through `gltf-transform optimize` (`@gltf-transform/cli`, included as a devDependency) with Draco mesh compression + WebP texture compression → **2.19 MB** at `public/models/model.glb`.
- Draco's decoder (wasm + JS) is self-hosted at `public/draco/gltf/` (copied from `three`'s example libs) — no CDN dependency.
- To re-run optimization on a new source model:
  ```bash
  npx gltf-transform optimize public/models/source.glb public/models/model.glb \
    --compress draco --texture-compress webp --texture-size 2048
  ```

## Notes / next steps
- The `#trabajos` section in `src/pages/index.astro` is a placeholder so there's scroll room below the hero — swap in the real "Conócenos" / "Trabajos" / "Contact" sections.
- Nav links in the header are anchor placeholders (`#conocenos`, `#trabajos`, `#contact`) — point them at real routes/sections as the rest of the site is built out.
- Scroll-driven range is currently `+=70%` of the viewport height (see `scrollTrigger.end` in `hero-scene.js`) — tune this if you want the shrink/fade to happen over a shorter or longer scroll distance.
