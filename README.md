# AkariuPost

Aplikasi desktop berbasis Tauri 2 dan React.

## Prasyarat

- Node.js 20 atau lebih baru
- Rust (stable)

## Pengembangan

```bash
npm install
npm run tauri dev
```

## Build

```bash
npm install
npm run tauri build
```

Hasil build ada di `src-tauri/target/release/`.

## Struktur

- `src/` — antarmuka React
- `src-tauri/` — backend Rust dan konfigurasi Tauri
