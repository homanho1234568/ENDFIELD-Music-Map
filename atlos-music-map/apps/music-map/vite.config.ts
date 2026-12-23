import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Standalone Atlos full-map surface for the Endfield Music Map.
// It imports the unmodified Atlos map-core modules from ../../src
// (SmoothTileLayer, SmoothWheelZoom, CoverageBounds, tile coverage
// helpers, REGION_DICT, TILE_SIZE) and feeds them locally generated
// tiles under public/clips/. No Atlos private assets are used.
export default defineConfig({
    base: './',
    define: {
        __ASSETS_HOST__: JSON.stringify(''),
        __TILE_VERSIONS__: 'undefined',
    },
    resolve: {
        alias: [
            { find: '@', replacement: resolve(import.meta.dirname, '../../src') },
            // Upstream modules live outside this app, so bare imports
            // must resolve against this app's node_modules.
            { find: /^leaflet$/, replacement: resolve(import.meta.dirname, 'node_modules/leaflet/dist/leaflet-src.js') },
            { find: /^d3$/, replacement: resolve(import.meta.dirname, 'node_modules/d3-polygon/dist/d3-polygon.mjs') },
            { find: /^trackpad-input$/, replacement: resolve(import.meta.dirname, 'node_modules/trackpad-input/dist/index.js') },
            { find: /^accept-language-parser$/, replacement: resolve(import.meta.dirname, 'node_modules/accept-language-parser/index.js') },
        ],
    },
    server: {
        port: 5177,
        strictPort: true,
        fs: { allow: [resolve(import.meta.dirname, '../..')] },
    },
    build: {
        target: 'es2020',
        reportCompressedSize: false,
        outDir: resolve(import.meta.dirname, 'dist'),
        emptyOutDir: true,
        assetsDir: 'assets',
        rollupOptions: {
            output: {
                entryFileNames: 'assets/music-map-[hash].js',
                chunkFileNames: 'assets/music-map-[name]-[hash].js',
                assetFileNames: 'assets/music-map-[name]-[hash][extname]',
            },
        },
    },
});
