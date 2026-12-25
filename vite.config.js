import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// base relatif: hasil build bisa ditaruh di subfolder mana pun
export default defineConfig({ base: './', plugins: [svelte()] });
