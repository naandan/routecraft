import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { TYPES, commands, defaultCert, defaults, generate, installScript, hostnames, validate } from '../src/nginx.js';
import { parse } from '../src/storage.js';

const make = (o) => ({ ...defaults(), ...o });
const run = promisify(execFile);
const ipv6 = Object.values(networkInterfaces()).flat().some((i) => i.family === 'IPv6');
const hasNginx = !spawnSync('nginx', ['-v']).error && !spawnSync('openssl', ['version']).error;

test('www diarahkan ke domain utama tanpa redirect loop', () => {
  const c = make({ domains: 'www.example.com example.com api.example.com', canonical: 'apex' });
  assert.deepEqual(hostnames(c).names, ['example.com', 'api.example.com']);
  assert.match(generate(c), /server_name www\.example\.com;\n\n\s+return 301 \$scheme:\/\/example\.com\$request_uri;/);
});

test('nilai berisi karakter khusus tetap satu argumen', () => {
  assert.match(generate(make({ type: 'static', root: '/srv/my site; }' })), /root "\/srv\/my site; \}";/);
});

test('validasi menangkap input salah dan meloloskan default', () => {
  assert.deepEqual(validate(defaults()), []);
  assert.equal(validate(make({ domains: 'https://example.com' })).length, 1);
  assert.equal(validate(make({ port: null })).length, 1);
  assert.equal(validate(make({ locations: [{ path: '/', action: 'deny', target: '' }] })).length, 1);
  assert.deepEqual(validate(make({ upstreams: 'http://a:1\nhttp://b:2/' })), []);
  assert.equal(validate(make({ upstreams: 'http://a:1/x\nhttp://b:2' })).length, 1);
});

test('perintah certbot cocok dengan domain dan path sertifikat', () => {
  const certbot = (o) => commands(make({ ssl: true, ...o })).find((s) => s.cmd.includes('certonly'))?.cmd;
  const c = { domains: 'www.toko.id', canonical: 'apex' };
  assert.equal(certbot(c), `sudo certbot certonly --nginx --keep-until-expiring --cert-name toko.id -d 'toko.id' -d 'www.toko.id' --deploy-hook "systemctl reload nginx"`);
  assert.equal(defaultCert(make(c), 'fullchain'), '/etc/letsencrypt/live/toko.id/fullchain.pem');
  assert.match(certbot({ domains: '*.toko.id' }), /--manual --preferred-challenges dns --keep-until-expiring --cert-name toko\.id -d '\*\.toko\.id'/);
  assert.match(certbot({ domains: 'toko.id www.toko.id *.toko.id a.b.toko.id' }), /-d 'toko\.id' -d '\*\.toko\.id' -d 'a\.b\.toko\.id' --deploy/);
  assert.equal(certbot({ domains: "_ ~^x$ a';reboot;'.id" }), undefined);
  assert.equal(certbot({ cert: '/etc/ssl/a.pem', key: '/etc/ssl/a.key' }), undefined);
  assert.ok(certbot({ domains: 'toko.id', cert: '/etc/letsencrypt/live/toko.id/fullchain.pem', key: '/etc/letsencrypt/live/toko.id/privkey.pem' }));
  assert.equal(certbot({ ssl: false }), undefined);
});

test('perintah pasang otomatis valid di bash dan memuat config utuh', () => {
  for (const [type] of TYPES)
    for (const ssl of [false, true]) {
      const c = make({ type, ssl, http2: 'new', custom: "# it's $HOME `x`" });
      const s = installScript(c);
      const r = spawnSync('bash', ['-n'], { input: s, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.ok(s.includes(generate({ ...c, http2: 'old' })));
      assert.equal(s.includes('certbot certonly'), ssl);
    }
});

test('perintah pasang memakai teks yang diedit manual', () => {
  const s = installScript(make({ manual: '# punyaku\nROUTECRAFT_EOF' }));
  assert.ok(s.includes("<<'ROUTECRAFT_EOF_' &&\n# punyaku\nROUTECRAFT_EOF\nROUTECRAFT_EOF_\n"));
  assert.ok(!s.includes('server_name'));
});

test('data tersimpan yang rusak atau lama tidak bikin crash', () => {
  assert.equal(parse('rusak'), null);
  assert.equal(parse('{"configs":[]}'), null);
  const s = parse('{"configs":[{"id":"a","name":"Lama"}],"activeId":"hilang"}');
  assert.equal(s.activeId, 'a');
  assert.equal(s.configs[0].port, 80);
});

test('nginx -t menerima semua kombinasi', { concurrency: true, skip: !hasNginx && 'nginx/openssl tidak terpasang' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'routecraft-'));
  const cert = join(dir, 'c.pem');
  const key = join(dir, 'k.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=example.com', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  writeFileSync(join(dir, 'fastcgi_params'), '');

  const locations = [
    { path: '/api/', action: 'proxy', target: '127.0.0.1:4000/' },
    { path: '~* ^/v[0-9]{1,2}/', action: 'proxy', target: 'http://127.0.0.1:4001' },
    { path: '/files/', action: 'alias', target: '/srv/files' },
    { path: '= /lama', action: 'redirect', target: 'https://example.org/' },
    { path: '/rahasia', action: 'deny', target: '' },
  ];
  const full = { locations, rateLimit: true, auth: true, custom: 'add_header X-Test "1";' };
  // Satu subtest per jenis situs, jalan bersamaan.
  await Promise.all(TYPES.map(([type]) => t.test(type, async () => {
    const file = join(dir, `${type}.conf`);
    for (const extra of [{}, full])
      for (const ssl of [{}, { ssl: true, cert, key, hsts: true, http2: 'old' }, { ssl: true, cert, key, forceHttps: false, http2: 'off', sslPort: 8443 }])
        for (const canonical of ['none', 'apex', 'www'])
          for (const net of [{}, { upstreams: '127.0.0.1:3000\n127.0.0.1:3001', balance: 'least_conn', websocket: false }]) {
            const c = make({ type, canonical, ipv6, ...extra, ...ssl, ...net });
            assert.deepEqual(validate(c), []);
            const conf = generate(c);
            writeFileSync(file, `pid ${dir}/${type}.pid;\nerror_log stderr;\nevents {}\nhttp {\naccess_log off;\n${conf}\n}\n`);
            await run('nginx', ['-t', '-p', dir, '-c', file]).catch((e) => assert.fail(`${e.stderr}\n${conf}`));
          }
  })));
});
