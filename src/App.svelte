<script>
  import { TYPES, certDomains, commands, defaultCert, generate, installScript, slug, usesCertbot, validate } from './nginx.js';
  import { KEY, create, load, parse, save } from './storage.js';

  let store = $state(load());
  let saved = $state(true);
  let copied = $state({ text: '', ok: true });
  let timer;
  let view = $state('form'); // hanya dipakai di layar kecil

  const c = $derived(store.configs.find((x) => x.id === store.activeId));
  const auto = $derived(generate(c));
  const edited = $derived(c.manual !== null);
  const output = $derived(c.manual ?? auto);
  const script = $derived(installScript(c));
  // Teks yang diedit manual tidak lagi bergantung pada isian form
  const problems = $derived(edited ? [] : validate(c));
  const hasProxy = $derived(c.type === 'proxy' || c.locations.some((l) => l.action === 'proxy'));

  $effect(() => {
    saved = save(JSON.stringify(store));
  });

  // Ikuti perubahan dari tab lain supaya tidak saling menimpa.
  function onstorage(e) {
    const next = e.key === KEY && e.newValue && parse(e.newValue);
    if (!next) return;
    if (next.configs.some((x) => x.id === store.activeId)) next.activeId = store.activeId;
    store = next;
  }

  function add(cfg) {
    store.configs.push(cfg);
    store.activeId = cfg.id;
    view = 'form';
  }
  function duplicate() {
    const { id, ...rest } = $state.snapshot(c);
    add(create({ ...rest, name: `${c.name} (salinan)` }));
  }
  let dialog;
  let ask = $state({ title: '', text: '', action: '', run: () => {} });
  function confirmFirst(options) {
    ask = options;
    dialog.showModal();
  }
  const askRemove = () =>
    confirmFirst({ title: `Hapus "${c.name || 'Tanpa nama'}"?`, text: 'Config ini tidak bisa dikembalikan setelah dihapus.', action: 'Hapus config', run: remove });
  const askReset = () =>
    confirmFirst({ title: 'Kembalikan ke config otomatis?', text: 'Hasil edit manual akan dibuang.', action: 'Buang hasil edit', run: () => (c.manual = null) });

  function remove() {
    const i = store.configs.findIndex((x) => x.id === c.id);
    const rest = store.configs.filter((x) => x.id !== c.id);
    if (!rest.length) rest.push(create());
    store = { configs: rest, activeId: rest[Math.min(i, rest.length - 1)].id };
  }
  async function copy(text) {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    copied = { text, ok };
    clearTimeout(timer);
    timer = setTimeout(() => (copied = { text: '', ok: true }), 1800);
  }
  const copyLabel = (text) => (copied.text !== text ? 'Salin' : copied.ok ? 'Tersalin' : 'Gagal, salin manual');
  function edit(e) {
    const text = e.currentTarget.value;
    c.manual = text === auto ? null : text;
  }
  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: `${slug(c)}.conf` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // [indentasi, kata pertama, sisanya] untuk pewarnaan
  const rows = $derived(output.split('\n').map((l) => l.match(/^(\s*)(\S*)([^]*)$/).slice(1)));
</script>

<svelte:window {onstorage} />

{#snippet check(key, label, hint)}
  <label class="check">
    <input type="checkbox" bind:checked={c[key]} />
    <span>{label}{#if hint}<small>{hint}</small>{/if}</span>
  </label>
{/snippet}

{#snippet text(key, label, placeholder = '')}
  <label class="field">
    <span>{label}</span>
    <input class="mono" bind:value={c[key]} {placeholder} spellcheck="false" autocapitalize="off" autocomplete="off" />
  </label>
{/snippet}

{#snippet num(key, label)}
  <label class="field">
    <span>{label}</span>
    <input class="mono" type="number" min="0" bind:value={c[key]} />
  </label>
{/snippet}

<div class="app" data-view={view}>
  <aside>
    <h1>Routecraft</h1>
    <nav aria-label="Config tersimpan">
      {#each store.configs as item (item.id)}
        <button class="item" aria-current={item.id === store.activeId} onclick={() => (store.activeId = item.id)}>
          <strong>{item.name || 'Tanpa nama'}</strong>
          <small>{item.domains || 'Belum ada domain'}</small>
        </button>
      {/each}
    </nav>
    <button class="new" onclick={() => add(create())}>Config baru</button>
    <p class={['status', { bad: !saved }]} role="status">
      {saved ? 'Tersimpan otomatis di browser ini' : 'Gagal menyimpan: penyimpanan browser penuh atau diblokir'}
    </p>
  </aside>

  <div class="tabs">
    <button aria-pressed={view === 'form'} onclick={() => (view = 'form')}>Pengaturan</button>
    <button aria-pressed={view === 'output'} onclick={() => (view = 'output')}>Hasil{problems.length ? ` (${problems.length} masalah)` : ''}</button>
  </div>

  <main>
    <div class="title">
      <input aria-label="Nama config" bind:value={c.name} placeholder="Nama config" />
      <button onclick={duplicate}>Duplikat</button>
      <button class="danger" onclick={askRemove}>Hapus</button>
    </div>

    <fieldset class="types">
      <legend>Jenis situs</legend>
      {#each TYPES as [value, label, hint]}
        <label>
          <input type="radio" name="type" {value} bind:group={c.type} />
          <span>{label}<small>{hint}</small></span>
        </label>
      {/each}
    </fieldset>

    <fieldset>
      <legend>Domain</legend>
      {@render text('domains', 'Nama domain, pisahkan dengan spasi', 'example.com api.example.com')}
      <div class="row">
        <label class="field">
          <span>Arahkan www</span>
          <select bind:value={c.canonical}>
            <option value="none">Tidak diatur</option>
            <option value="apex">www ke tanpa www</option>
            <option value="www">Tanpa www ke www</option>
          </select>
        </label>
        {@render num('port', 'Port HTTP')}
      </div>
      {@render check('ipv6', 'Dengarkan IPv6 juga')}
    </fieldset>

    <fieldset>
      <legend>{TYPES.find((t) => t[0] === c.type)[1]}</legend>
      {#if c.type === 'proxy'}
        <label class="field">
          <span>Alamat backend, satu per baris</span>
          <textarea class="mono" rows="2" bind:value={c.upstreams} spellcheck="false"></textarea>
        </label>
        {#if c.upstreams.trim().includes('\n')}
          <label class="field">
            <span>Pembagian beban</span>
            <select bind:value={c.balance}>
              <option value="">Bergiliran (round robin)</option>
              <option value="least_conn">Koneksi paling sedikit</option>
              <option value="ip_hash">Tetap per IP pengunjung</option>
            </select>
          </label>
        {/if}
      {:else if c.type === 'redirect'}
        {@render text('redirectTo', 'URL tujuan', 'https://example.org')}
        <label class="field">
          <span>Jenis redirect</span>
          <select bind:value={c.redirectCode}>
            <option value="301">301 permanen</option>
            <option value="302">302 sementara</option>
            <option value="308">308 permanen, metode tetap</option>
            <option value="307">307 sementara, metode tetap</option>
          </select>
        </label>
        {@render check('keepPath', 'Bawa path dan query ke tujuan')}
      {:else}
        {@render text('root', 'Folder root', '/var/www/html')}
        {#if c.type === 'php'}{@render text('phpSocket', 'Alamat PHP-FPM', '127.0.0.1:9000')}{/if}
        {@render check('cacheAssets', 'Cache aset 30 hari', 'CSS, JS, gambar, font')}
      {/if}
      {#if hasProxy && c.type !== 'redirect'}
        {@render num('timeout', 'Timeout backend (detik)')}
        {@render check('websocket', 'Dukung WebSocket')}
      {/if}
    </fieldset>

    <fieldset>
      <legend>HTTPS</legend>
      {@render check('ssl', 'Aktifkan HTTPS', 'Perintah Certbot untuk sertifikat gratis muncul di bawah hasil config')}
      {#if c.ssl}
        {@render text('cert', 'Sertifikat', defaultCert(c, 'fullchain'))}
        {@render text('key', 'Private key', defaultCert(c, 'privkey'))}
        <div class="row">
          {@render num('sslPort', 'Port HTTPS')}
          <label class="field">
            <span>HTTP/2</span>
            <select bind:value={c.http2}>
              <option value="old">Aktif, semua versi nginx</option>
              <option value="new">Aktif, khusus nginx 1.25.1 ke atas</option>
              <option value="off">Mati</option>
            </select>
          </label>
        </div>
        {@render check('forceHttps', 'Alihkan HTTP ke HTTPS')}
        {#if c.type !== 'redirect'}
          {@render check('hsts', 'HSTS', 'Browser akan menolak HTTP selama setahun')}
        {/if}
      {/if}
    </fieldset>

    {#if c.type !== 'redirect'}
      <fieldset>
        <legend>Path tambahan</legend>
        {#each c.locations as l, i}
          <div class="loc">
            <input class="mono" aria-label="Path" placeholder="/api/" bind:value={l.path} spellcheck="false" autocapitalize="off" />
            <select aria-label="Aksi" bind:value={l.action}>
              <option value="proxy">Teruskan ke backend</option>
              <option value="alias">Sajikan folder</option>
              <option value="redirect">Redirect</option>
              <option value="deny">Tolak akses</option>
            </select>
            {#if l.action !== 'deny'}
              <input
                class="mono target"
                aria-label="Tujuan"
                placeholder={{ proxy: 'http://127.0.0.1:4000', alias: '/srv/files/', redirect: 'https://example.org/' }[l.action]}
                bind:value={l.target}
                spellcheck="false"
                autocapitalize="off"
              />
            {/if}
            <button aria-label="Hapus path {l.path}" onclick={() => c.locations.splice(i, 1)}>Hapus</button>
          </div>
        {/each}
        <button onclick={() => c.locations.push({ path: '', action: 'proxy', target: '' })}>Tambah path</button>
      </fieldset>

      <fieldset>
        <legend>Performa dan keamanan</legend>
        {@render num('bodySize', 'Batas upload (MB)')}
        {@render check('gzip', 'Kompresi gzip')}
        {@render check('securityHeaders', 'Header keamanan', 'nosniff, anti-iframe, referrer policy')}
        {@render check('logs', 'File log terpisah')}
        {@render check('rateLimit', 'Rate limit per IP')}
        {#if c.rateLimit}
          <div class="row">{@render num('rate', 'Request per detik')}{@render num('burst', 'Toleransi lonjakan')}</div>
        {/if}
        {@render check('auth', 'Kunci dengan password')}
        {#if c.auth}{@render text('authFile', 'File htpasswd')}{/if}
      </fieldset>

      <fieldset>
        <legend>Directive tambahan</legend>
        <label class="field">
          <span>Ditulis apa adanya di dalam blok server</span>
          <textarea class="mono" rows="3" bind:value={c.custom} spellcheck="false"></textarea>
        </label>
      </fieldset>
    {/if}
  </main>

  <section class="output" aria-label="Hasil config">
    <header>
      <span class="mono">{slug(c)}.conf</span>
      <button onclick={download}>Unduh</button>
      <button class="primary" onclick={() => copy(output)} aria-live="polite">{copyLabel(output)}</button>
    </header>
    {#if problems.length}
      <ul class="problems">{#each problems as p}<li>{p}</li>{/each}</ul>
    {/if}
    {#if edited}
      <div class="edited">
        <span>Diedit manual. Perubahan di pengaturan tidak mengubah teks ini.</span>
        <button onclick={askReset}>Kembalikan otomatis</button>
      </div>
    {/if}
    <div class="editor">
      <!-- pre memberi warna dan ukuran, textarea transparan di atasnya menerima ketikan -->
      <pre aria-hidden="true">{#each rows as [pad, head, rest]}{#if head.startsWith('#')}<i>{pad}{head}{rest}</i>{:else}{pad}<b>{head}</b>{rest}{/if}{'\n'}{/each}</pre>
      <textarea aria-label="Isi config, bisa diedit" value={output} oninput={edit} wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
    </div>
    <footer>
      {#if !c.ssl}
        <div class="tip">
          <span><strong>Butuh sertifikat SSL gratis?</strong> Aktifkan HTTPS untuk melihat perintah Certbot.</span>
          <button onclick={() => (c.ssl = true)}>Aktifkan HTTPS</button>
        </div>
      {:else if !usesCertbot(c)}
        <p class="tip">Perintah Certbot disembunyikan karena kamu memakai sertifikat sendiri. Kosongkan kolom Sertifikat dan Private key untuk memakainya.</p>
      {:else if !certDomains(c).length}
        <p class="tip">Isi nama domain lengkap, misalnya example.com, untuk melihat perintah Certbot.</p>
      {/if}
      <ol>
        <li>
          <span>Arahkan DNS {certDomains(c).join(', ') || 'domain'} ke IP server ini</span>
          <small>A record untuk IPv4. Tunggu sampai domain mengarah ke server, dan buka port {c.port}{c.ssl ? ` dan ${c.sslPort}` : ''}.</small>
        </li>
        <li>
          <span>Tempel satu perintah ini di terminal server (Debian/Ubuntu)</span>
          <div class="cmd">
            <button class="primary" disabled={problems.length > 0} onclick={() => copy(script)}>
              {copied.text === script ? copyLabel(script) : 'Salin perintah pasang otomatis'}
            </button>
          </div>
          <small>
            {#if problems.length}
              Perbaiki dulu masalah yang tertulis di atas.
            {:else}
              Memasang nginx{c.ssl && usesCertbot(c) ? ', mengambil sertifikat SSL' : ''}, menulis config, mengecek, lalu mengaktifkannya.
            {/if}
          </small>
          <details><summary>Lihat isi perintah</summary><pre>{script}</pre></details>
        </li>
      </ol>
      <details>
        <summary>Pasang manual per langkah</summary>
      <ol>
        {#each commands(c) as { label, cmd, note }}
          <li>
            <span>{label}</span>
            <div class="cmd">
              <code>{cmd}</code>
              <button aria-label="Salin perintah: {label}" onclick={() => copy(cmd)}>{copyLabel(cmd)}</button>
            </div>
            {#if note}<small>{note}</small>{/if}
          </li>
        {/each}
      </ol>
      </details>
    </footer>
  </section>
</div>

<!-- <dialog> bawaan sudah mengurus fokus, Esc, dan latar belakang -->
<dialog bind:this={dialog} aria-labelledby="ask-title" aria-describedby="ask-text">
  <h2 id="ask-title">{ask.title}</h2>
  <p id="ask-text">{ask.text}</p>
  <form method="dialog">
    <button>Batal</button>
    <button class="destroy" onclick={() => ask.run()}>{ask.action}</button>
  </form>
</dialog>
