# TFStudio browser demo

Run these commands from `app/`:

```sh
npm ci
npm ci --prefix demo
npm exec -- tsc -p demo/tsconfig.json
npm exec -- vite build --config vite.demo.config.ts
```

Serve the contents of `demo/dist/` at `/demo/`. The static host should serve
`.wasm` files as `application/wasm`. For a local check, run
`npm exec -- vite preview --config vite.demo.config.ts` and open `/demo/`.

Select an example and open **Analysis → T/R/A** to plot either coating or
the total response of both coatings and the substrate. Optical Evaluation
supports collimated and cone illumination, including uniform, Lambertian,
and user-defined cone distributions.

The browser uses the same tmmcore 0.5.1 WASM package as legacy TFStudio at
`7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9`. The incoherent plate calculation
and cone quadrature follow that revision's `thinFilmMath/totalSystem.js`
and `optimizer/coneAngle/` under `src/utils/physics/`.

Designs and preferences are stored in this browser's site data. The spectrum
can be downloaded as CSV.

Other backend analyses, optimization, design-file import, native windows,
scripting, and desktop automation require the desktop app.
