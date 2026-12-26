import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

/** Link-preview tags (chat apps, social sites) need absolute URLs, so they are added only when
 *  the public address is known (VITE_PUBLIC_URL, set by CI for GitHub Pages). */
function sharePreview(publicUrl: string | undefined): Plugin {
  return {
    name: 'share-preview',
    transformIndexHtml() {
      if (!publicUrl) return [];
      const base = publicUrl.endsWith('/') ? publicUrl : `${publicUrl}/`;
      const meta = (property: string, content: string) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const });
      return [
        meta('og:type', 'website'),
        // (chat apps read these without running the game, so they say it in both languages)
        meta('og:site_name', '刮刮喵 · Scratch Meow'),
        meta('og:title', '刮刮喵 · 刮开有惊喜 | Scratch Meow'),
        meta('og:description', '刮刮卡放置小游戏，还能做一张惊喜卡发给朋友亲手刮开。A cozy scratch-card game run by cats — and surprise cards for friends to scratch.'),
        meta('og:url', base),
        meta('og:image', `${base}og.png`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const },
      ];
    },
  };
}

const BUILD_PLACEHOLDER = '__guaguamiao_build_id__';
/** Files left out of the offline copy: the link-preview image is only ever fetched by chat apps, and
 *  the large install icons only by the browser's install flow (online; an installed app keeps its own). */
const NOT_OFFLINE = new Set(['og.png', 'sw.js', 'icons/icon-512.png', 'icons/maskable-512.png']);

function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listFiles(join(dir, d.name), `${prefix}${d.name}/`) : [`${prefix}${d.name}`],
  );
}

/**
 * Emits sw.js for this build. Its id is a fingerprint of everything the build ships (hashed bundle
 * names, index.html, public/ files), stamped into both the worker and the app (__BUILD_ID__), and
 * the worker pre-caches the complete list of files, so the offline copy is always one whole version.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
      const publicFiles = listFiles(publicDir).sort();
      const hash = createHash('sha256');
      for (const name of Object.keys(bundle).sort()) {
        hash.update(name);
        const item = bundle[name];
        if (name.endsWith('.html') && item.type === 'asset') hash.update(String(item.source));
      }
      for (const f of publicFiles) hash.update(f).update(readFileSync(join(publicDir, f)));
      const id = hash.digest('hex').slice(0, 12);
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') item.code = item.code.replaceAll(BUILD_PLACEHOLDER, id);
      }
      const files = [...Object.keys(bundle).filter((n) => n !== 'index.html'), ...publicFiles].filter((n) => !NOT_OFFLINE.has(n));
      const precache = ['./', ...files.sort().map((n) => `./${n}`)];
      const source = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8')
        .replace('__BUILD_ID__', id)
        .replace('__PRECACHE__', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// base './' lets the same build run from any sub-path (static hosting, Capacitor's local server).
export default defineConfig(({ command, mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), 'VITE_') };
  return {
    base: './',
    plugins: [react(), sharePreview(env.VITE_PUBLIC_URL), serviceWorker()],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      // the real id is only known once the bundle is written (see serviceWorker above)
      __BUILD_ID__: JSON.stringify(command === 'build' ? BUILD_PLACEHOLDER : 'dev'),
    },
    build: { target: 'es2020', chunkSizeWarningLimit: 800 },
    server: { host: true, port: 5173 },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  } as never;
});
