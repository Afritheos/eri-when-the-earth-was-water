import { defineConfig } from 'vite';

// Folds the built script into index.html, so dist/index.html is one file
// that runs by double-click as well as from any web host.
const inline = () => ({
  name: 'inline-everything',
  enforce: 'post',
  generateBundle(_, bundle) {
    const html = bundle['index.html'];
    for (const [name, chunk] of Object.entries(bundle)) {
      if (chunk.type === 'chunk') {
        const code = chunk.code.replace(/<\/script/g, '<\\/script');
        html.source = html.source.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/, '');
        html.source = html.source.replace('</body>', () => `<script type="module">${code}</script>\n</body>`);
        delete bundle[name];
      } else if (name.endsWith('.css')) {
        html.source = html.source.replace(/<link[^>]*rel="stylesheet"[^>]*>/, () => `<style>${chunk.source}</style>`);
        delete bundle[name];
      }
    }
  },
});

export default defineConfig({
  base: './',
  server: { port: 5188, strictPort: true },
  build: { target: 'es2022', modulePreload: false, chunkSizeWarningLimit: 3000 },
  plugins: [inline()],
});
