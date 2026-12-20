import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
        meta('og:site_name', '刮刮喵'),
        meta('og:title', '刮刮喵 · 刮开有惊喜'),
        meta('og:description', '刮刮卡放置小游戏：亲手刮卡、雇猫咪自动刮。还能做一张写着心里话的刮刮卡，发给朋友亲手刮开。'),
        meta('og:url', base),
        meta('og:image', `${base}og.png`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const },
      ];
    },
  };
}

/** Emits sw.js with a fingerprint of this build, so each deploy installs a new service worker. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const id = createHash('sha256').update(Object.keys(bundle).sort().join('|')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8').replace('__BUILD_ID__', id);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// base './' lets the same build run from any sub-path (static hosting, Capacitor's local server).
export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), 'VITE_') };
  return {
    base: './',
    plugins: [react(), sharePreview(env.VITE_PUBLIC_URL), serviceWorker()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: { target: 'es2020', chunkSizeWarningLimit: 800 },
    server: { host: true, port: 5173 },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  } as never;
});
