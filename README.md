# Routecraft

Generator konfigurasi nginx yang jalan sepenuhnya di browser. Dibuat dengan Svelte 5 + Vite, tanpa backend dan tanpa library UI.

- Reverse proxy (termasuk load balancing dan WebSocket), SPA, situs statis, PHP-FPM, redirect
- HTTPS, HTTP/2, HSTS, redirect www, gzip, cache aset, rate limit, basic auth, path tambahan
- Satu perintah pasang otomatis (nginx, sertifikat Certbot, config), cukup arahkan DNS
- Perintah Certbot per langkah, termasuk wildcard
- Teks config bisa diedit langsung di halaman
- Banyak config sekaligus, tersimpan otomatis di `localStorage` (key `routecraft.v1`)

## Jalankan

```sh
npm install
npm run dev      # mode development
npm run build    # hasil statis di dist/
npm test         # ikut menjalankan `nginx -t` kalau nginx dan openssl terpasang
```

Isi `dist/` bisa ditaruh di hosting statis mana pun. Data hanya ada di browser yang dipakai, jadi hilang kalau data situs dihapus.
