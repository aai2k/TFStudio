# TFStudio browser demo

Install the Rust target and the matching wasm-bindgen CLI. Get the CLI version
from the wasm-bindgen entry in `Cargo.lock`.

```sh
rustup target add wasm32-unknown-unknown
cargo install --locked wasm-bindgen-cli --version 0.2.130
cd app
npm ci
npm run --prefix demo build:wasm
npm test --prefix demo
npm exec -- tsc -p demo/tsconfig.json
npm exec -- vite build --config vite.demo.config.ts
```

Serve `demo/dist/` at `/demo/`. Serve `.wasm` as `application/wasm` and set
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` on the demo and its worker assets.
These headers let Stop signal the running calculation and return the results
already accepted. Vite's preview uses these headers.

```sh
npm exec -- vite preview --config vite.demo.config.ts
```

Open `/demo/`, choose an example design, then use Analysis, Optimization or
Production. The worker runs the same Rust analysis, refinement, synthesis and
monitoring calculations as the desktop app, with one compute thread per job.
Use Open to import a `.tfs` and Save to keep it in browser storage. On first use, the browser copies saved
designs, materials and presets from the 2.1.0 demo on the same site.

Import AGF catalogs and material files from the Material Editor. The Process Exporter downloads a ZIP
of its files. The Monitor Worksheet also uses a ZIP when an export contains more than one file.

The desktop app provides native windows, runs JavaScript and Python scripts,
imports designs that need local material databases, and connects to other
programs through Interactive. The browser can open and download script files.
