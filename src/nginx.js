// Generator murni (tanpa DOM): objek config masuk, teks nginx keluar.

export const TYPES = [
  ['proxy', 'Reverse proxy', 'Teruskan ke Node, Go, Python, Docker'],
  ['spa', 'SPA', 'React, Vue, Svelte dengan client-side routing'],
  ['static', 'Situs statis', 'File HTML biasa'],
  ['php', 'PHP-FPM', 'Laravel, WordPress'],
  ['redirect', 'Redirect', 'Alihkan domain ke alamat lain'],
];

export const defaults = () => ({
  name: 'Config baru',
  type: 'proxy',
  domains: 'example.com',
  port: 80,
  ipv6: true,
  canonical: 'none', // none | apex | www
  root: '/var/www/html',
  upstreams: 'http://127.0.0.1:3000',
  balance: '', // '' | least_conn | ip_hash
  websocket: true,
  timeout: 60,
  phpSocket: 'unix:/run/php/php8.3-fpm.sock',
  redirectTo: 'https://example.org',
  redirectCode: '301',
  keepPath: true,
  ssl: false,
  sslPort: 443,
  cert: '',
  key: '',
  forceHttps: true,
  http2: 'old', // off | old (semua versi) | new (>= 1.25.1)
  hsts: false,
  gzip: true,
  cacheAssets: true,
  securityHeaders: true,
  bodySize: 10,
  rateLimit: false,
  rate: 10,
  burst: 20,
  auth: false,
  authFile: '/etc/nginx/.htpasswd',
  logs: false,
  locations: [], // { path, action: proxy | alias | redirect | deny, target }
  custom: '',
  manual: null, // teks hasil edit langsung; null = ikut pengaturan
});

const words = (s) => String(s ?? '').split(/[\s,]+/).filter(Boolean);
const lines = (s) => String(s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

/** Kutip nilai yang mengandung karakter khusus nginx supaya tetap satu argumen. */
const q = (s) => {
  s = String(s ?? '').trim();
  return s && !/[\s;{}"'#]/.test(s) ? s : `"${s.replace(/(["\\])/g, '\\$1')}"`;
};
const withScheme = (s) => (/^https?:\/\//.test(s) ? s : `http://${s}`);

/** "~* \.php$" -> ["~*", "\.php$"]; "/api" -> ["", "/api"] */
const splitPath = (p) => {
  const m = String(p).trim().match(/^(=|~\*|~|\^~)\s*(.*)$/);
  return m ? [m[1], m[2]] : ['', String(p).trim()];
};

export function hostnames(c) {
  const all = [...new Set(words(c.domains))];
  if (!all.length) return { names: ['_'], canonical: '', other: '' };
  if (c.canonical === 'none') return { names: all, canonical: '', other: '' };
  const apex = all[0].replace(/^www\./, '');
  const canonical = c.canonical === 'www' ? `www.${apex}` : apex;
  const other = c.canonical === 'www' ? apex : `www.${apex}`;
  const rest = all.filter((n) => n !== canonical && n !== other);
  return { names: [canonical, ...rest], canonical, other };
}

/** Domain yang bisa dimintakan sertifikat. Regex, "_" dan "example.*" dilewati. */
export function certDomains(c) {
  const { names, other } = hostnames(c);
  const all = [...names, other].flatMap((d) => (d.startsWith('.') ? [d.slice(1), `*${d}`] : [d]));
  const valid = new Set(all.filter((d) => /^(\*\.)?[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u.test(d)).map(ascii));
  // Let's Encrypt menolak domain yang sudah tercakup wildcard di permintaan yang sama
  return [...valid].filter((d) => d.startsWith('*') || !valid.has(d.replace(/^[^.]+/, '*')));
}
// Certbot butuh punycode untuk domain non-ASCII
const ascii = (d) => {
  try {
    return new URL(`http://${d}`).hostname;
  } catch {
    return d;
  }
};
const certName = (c) => (certDomains(c)[0] ?? 'example.com').replace(/^(\*|www)\./, '');

export const defaultCert = (c, file) => `/etc/letsencrypt/live/${certName(c)}/${file}.pem`;

/** Benar kalau path sertifikat kosong atau sama dengan lokasi bawaan Certbot. */
export const usesCertbot = (c) =>
  ['', defaultCert(c, 'fullchain')].includes(c.cert.trim()) && ['', defaultCert(c, 'privkey')].includes(c.key.trim());

/** Perintah terminal berurutan: sertifikat harus ada sebelum config HTTPS dipasang. */
export function commands(c) {
  const steps = [];
  const domains = certDomains(c);
  if (c.ssl && usesCertbot(c) && domains.length) {
    const wildcard = domains.some((d) => d.startsWith('*'));
    steps.push({ label: 'Pasang Certbot (Debian/Ubuntu)', cmd: 'sudo apt install certbot python3-certbot-nginx' });
    steps.push({
      label: 'Minta sertifikat, sebelum memasang config ini',
      cmd: [
        'sudo certbot certonly',
        wildcard ? '--manual --preferred-challenges dns' : '--nginx',
        '--keep-until-expiring',
        `--cert-name ${certName(c)}`,
        ...domains.map((d) => `-d '${d}'`),
        '--deploy-hook "systemctl reload nginx"',
      ].join(' '),
      note: wildcard
        ? 'Wildcard diverifikasi lewat TXT record DNS dan tidak diperpanjang otomatis dengan cara manual ini.'
        : 'Domain harus sudah mengarah ke server ini dan port 80 terbuka.',
    });
  }
  steps.push({ label: `Simpan ${slug(c)}.conf di /etc/nginx/conf.d/, lalu cek dan pasang`, cmd: 'sudo nginx -t && sudo systemctl reload nginx' });
  return steps;
}

/**
 * Satu perintah yang memasang semuanya. Dibungkus { } supaya shell membaca seluruh teks dulu,
 * jadi pertanyaan dari certbot tidak memakan baris berikutnya.
 */
export function installScript(c) {
  const file = `/etc/nginx/conf.d/${slug(c)}.conf`;
  const certbot = commands(c).find((s) => s.cmd.includes('certbot certonly'))?.cmd;
  // nginx dari apt sering di bawah 1.25.1, jadi pakai sintaks yang diterima semua versi
  const conf = c.manual ?? generate({ ...c, http2: c.http2 === 'off' ? 'off' : 'old' });
  let eof = 'ROUTECRAFT_EOF';
  while (conf.includes(eof)) eof += '_';
  return [
    '{',
    `sudo apt update && sudo apt install -y nginx${certbot ? ' certbot python3-certbot-nginx' : ''} &&`,
    ...(certbot ? [`${certbot} &&`] : []),
    `sudo tee ${file} > /dev/null <<'${eof}' &&`,
    `${conf.replace(/\n*$/, '\n')}${eof}`,
    `{ sudo nginx -t || { sudo mv ${file} ${file}.gagal; false; }; } &&`,
    `sudo systemctl reload nginx && echo 'Selesai: ${slug(c)} sudah aktif'`,
    '}',
  ].join('\n');
}

export function slug(c) {
  const base = words(c.domains)[0] ?? c.name;
  return base.replace(/^www\./, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'site';
}

/** Kembalikan daftar masalah yang bikin nginx menolak atau salah baca config. */
export function validate(c) {
  const out = [];
  const domains = words(c.domains);
  const port = (n) => Number.isInteger(n) && n > 0 && n < 65536;
  const bad = domains.find((d) => d !== '_' && !/^~|^[\p{L}\p{N}*._-]+$/u.test(d));
  if (!domains.length) out.push('Domain masih kosong, jadi server_name memakai "_".');
  if (bad) out.push(`Domain "${bad}" tidak valid. Tulis tanpa http:// dan tanpa path.`);
  if (c.canonical !== 'none' && /^[~*_.]/.test(domains[0] ?? '_'))
    out.push('Arahkan www butuh domain biasa di urutan pertama, bukan wildcard atau regex.');
  if (!port(c.port)) out.push('Port HTTP harus angka 1 sampai 65535.');
  if (c.ssl && !port(c.sslPort)) out.push('Port HTTPS harus angka 1 sampai 65535.');
  if (c.ssl && c.port === c.sslPort) out.push('Port HTTP dan HTTPS tidak boleh sama.');
  if (c.type === 'redirect') {
    if (!/^https?:\/\/[^/\s]+/.test(c.redirectTo)) out.push('Tujuan redirect harus URL lengkap, misalnya https://example.org.');
    return out;
  }
  if (!(c.bodySize >= 0)) out.push('Batas upload harus angka 0 atau lebih.');
  if (c.type === 'proxy') {
    const ups = lines(c.upstreams);
    if (!ups.length) out.push('Isi minimal satu alamat backend.');
    if (ups.length > 1 && ups.some((u) => /^https?:\/\/[^/]+\/./.test(withScheme(u))))
      out.push('Backend lebih dari satu tidak boleh memakai path, cukup host:port.');
    if (ups.length > 1 && new Set(ups.map((u) => withScheme(u).split(':')[0])).size > 1)
      out.push('Semua backend harus sama-sama http atau sama-sama https.');
    if (!(c.timeout > 0)) out.push('Timeout harus lebih dari 0 detik.');
  } else if (!c.root.startsWith('/')) out.push('Folder root harus path absolut, diawali "/".');
  if (c.type === 'php' && !c.phpSocket.trim()) out.push('Alamat PHP-FPM masih kosong.');
  if (c.rateLimit && !(c.rate > 0 && c.burst >= 0)) out.push('Isi rate limit dengan angka yang benar.');
  if (c.auth && !c.authFile.trim()) out.push('Path file htpasswd masih kosong.');
  const seen = new Set();
  for (const l of c.locations) {
    const [mod, path] = splitPath(l.path);
    const id = (mod === '^~' ? '' : mod) + path;
    if (!path) out.push('Ada aturan path yang masih kosong.');
    else if (id === '/') out.push('Path "/" sudah dipakai aplikasi utama. Pakai path lain.');
    else if (seen.has(id)) out.push(`Path "${l.path}" dipakai dua kali.`);
    else if (!mod.startsWith('~') && !path.startsWith('/')) out.push(`Path "${l.path}" harus diawali "/".`);
    seen.add(id);
    if (l.action !== 'deny' && !l.target.trim()) out.push(`Tujuan untuk path "${l.path}" masih kosong.`);
    if (l.action === 'proxy' && mod.startsWith('~') && /^https?:\/\/[^/]+\//.test(withScheme(l.target.trim())))
      out.push(`Path regex "${l.path}" tidak bisa diteruskan ke alamat yang memakai path.`);
  }
  return out;
}

export function generate(c) {
  const id = slug(c);
  const { names, canonical, other } = hostnames(c);
  const redirect = c.type === 'redirect';
  const ups = lines(c.upstreams);
  const pooled = c.type === 'proxy' && ups.length > 1;
  const proxies = c.type === 'proxy' || c.locations.some((l) => l.action === 'proxy');
  const websocket = !redirect && c.websocket && proxies;
  const force = c.ssl && c.forceHttps;
  const out = [];
  let depth = 0;

  const line = (s = '') => out.push(s && '    '.repeat(depth) + s);
  const gap = () => out.length && out.at(-1) !== '' && !out.at(-1).endsWith('{') && line();
  const block = (head, body) => {
    gap();
    line(`${head} {`);
    depth++;
    body();
    depth--;
    line('}');
  };

  const listen = (port, flags = '') => {
    line(`listen ${port}${flags};`);
    if (c.ipv6) line(`listen [::]:${port}${flags};`);
  };
  const listenAll = (secureOnly) => {
    if (!secureOnly) listen(c.port);
    if (c.ssl) {
      listen(c.sslPort, c.http2 === 'old' ? ' ssl http2' : ' ssl');
      if (c.http2 === 'new') line('http2 on;');
    }
  };
  const tls = () => {
    if (!c.ssl) return;
    gap();
    line(`ssl_certificate ${q(c.cert.trim() || defaultCert(c, 'fullchain'))};`);
    line(`ssl_certificate_key ${q(c.key.trim() || defaultCert(c, 'privkey'))};`);
    line('ssl_protocols TLSv1.2 TLSv1.3;');
    line('ssl_session_cache shared:SSL:10m;');
    line('ssl_session_timeout 1d;');
  };
  const proxyTo = (target) => {
    line(`proxy_pass ${q(target)};`);
    line('proxy_http_version 1.1;');
    line('proxy_set_header Host $host;');
    line('proxy_set_header X-Real-IP $remote_addr;');
    line('proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;');
    line('proxy_set_header X-Forwarded-Proto $scheme;');
    if (websocket) {
      line('proxy_set_header Upgrade $http_upgrade;');
      line(`proxy_set_header Connection $${id}_connection;`);
    } else if (pooled) line('proxy_set_header Connection "";');
    line(`proxy_read_timeout ${c.timeout}s;`);
  };

  line(`# ${c.name.replace(/\s+/g, ' ').trim() || id}`);
  line(`# Simpan sebagai /etc/nginx/conf.d/${id}.conf`);

  if (websocket) block(`map $http_upgrade $${id}_connection`, () => {
    line('default upgrade;');
    line(`'' ${pooled ? "''" : 'close'};`);
  });
  if (pooled) block(`upstream ${id}_backend`, () => {
    if (c.balance) line(`${c.balance};`);
    for (const u of ups) line(`server ${q(u.replace(/^https?:\/\//, '').replace(/\/+$/, ''))};`);
    line('keepalive 32;');
  });
  if (!redirect && c.rateLimit) {
    gap();
    line(`limit_req_zone $binary_remote_addr zone=${id}_limit:10m rate=${c.rate}r/s;`);
  }

  if (force) block('server', () => {
    listen(c.port);
    line(`server_name ${[...names, other].filter(Boolean).map(q).join(' ')};`);
    gap();
    line(`return 301 https://$host${c.sslPort === 443 ? '' : `:${c.sslPort}`}$request_uri;`);
  });

  if (other) block('server', () => {
    listenAll(force);
    line(`server_name ${q(other)};`);
    tls();
    gap();
    // Kalau HTTP dan HTTPS sama-sama melayani, $scheme menjaga protokol asal.
    const port = c.ssl ? c.sslPort : c.port;
    const suffix = port === (c.ssl ? 443 : 80) ? '' : `:${port}`;
    const scheme = c.ssl && (force || suffix) ? 'https' : '$scheme';
    line(`return 301 ${scheme}://${canonical}${suffix}$request_uri;`);
  });

  block('server', () => {
    listenAll(force);
    line(`server_name ${names.map(q).join(' ')};`);
    tls();

    if (redirect) {
      gap();
      const to = c.redirectTo.trim();
      line(`return ${c.redirectCode} ${q(c.keepPath ? to.replace(/\/+$/, '') + '$request_uri' : to)};`);
      return;
    }

    if (c.type !== 'proxy') {
      gap();
      line(`root ${q(c.root)};`);
      line(`index ${c.type === 'php' ? 'index.php index.html' : 'index.html'};`);
    }
    gap();
    line('server_tokens off;');
    line(`client_max_body_size ${c.bodySize}m;`);
    if (c.logs) {
      line(`access_log /var/log/nginx/${id}.access.log;`);
      line(`error_log /var/log/nginx/${id}.error.log warn;`);
    }
    if (c.rateLimit) line(`limit_req zone=${id}_limit burst=${c.burst} nodelay;`);
    if (c.auth) {
      line('auth_basic "Restricted";');
      line(`auth_basic_user_file ${q(c.authFile)};`);
    }
    if (c.securityHeaders || (c.ssl && c.hsts)) gap();
    if (c.securityHeaders) {
      line('add_header X-Content-Type-Options "nosniff" always;');
      line('add_header X-Frame-Options "SAMEORIGIN" always;');
      line('add_header Referrer-Policy "strict-origin-when-cross-origin" always;');
    }
    if (c.ssl && c.hsts) line('add_header Strict-Transport-Security "max-age=31536000" always;');
    if (c.gzip) {
      gap();
      line('gzip on;');
      line('gzip_vary on;');
      line('gzip_proxied any;');
      line('gzip_min_length 1024;');
      line('gzip_types text/plain text/css text/javascript application/javascript application/json application/xml image/svg+xml;');
    }

    for (const l of c.locations) {
      const [mod, path] = splitPath(l.path);
      if (!path) continue;
      const target = l.target.trim();
      // ^~ supaya regex aset / PHP di bawah tidak merebut path ini
      const m = mod || '^~';
      block(`location ${m} ${q(path)}`, () => {
        if (l.action === 'deny') line('return 403;');
        else if (l.action === 'redirect') line(`return 302 ${q(target)};`);
        else if (l.action === 'alias') line(`alias ${q(path.endsWith('/') && !target.endsWith('/') ? `${target}/` : target)};`);
        else proxyTo(withScheme(target));
      });
    }

    if (c.type === 'proxy') {
      const first = withScheme(ups[0] ?? '127.0.0.1:3000');
      block('location /', () => proxyTo(pooled ? `${first.split(':')[0]}://${id}_backend` : first));
      return custom();
    }

    const fallback = { spa: '/index.html', static: '=404', php: '/index.php?$query_string' }[c.type];
    block('location /', () => line(`try_files $uri $uri/ ${fallback};`));
    if (c.type === 'spa') block('location = /index.html', () => line('expires -1;'));
    if (c.type === 'php') block('location ~ \\.php$', () => {
      line('try_files $uri =404;');
      line('include fastcgi_params;');
      line('fastcgi_param SCRIPT_FILENAME $realpath_root$fastcgi_script_name;');
      line(`fastcgi_pass ${q(c.phpSocket)};`);
    });
    if (c.cacheAssets) block('location ~* \\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?)$', () => {
      line(`try_files $uri ${c.type === 'php' ? fallback : '=404'};`);
      line('expires 30d;');
    });
    block('location ~ /\\.(?!well-known)', () => line('deny all;'));
    custom();
  });

  function custom() {
    if (!c.custom.trim()) return;
    gap();
    for (const l of c.custom.trim().split('\n')) line(l.trimEnd());
  }

  return out.join('\n') + '\n';
}
