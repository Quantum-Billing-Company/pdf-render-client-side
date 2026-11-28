import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // the library is linked from ../.. (file:) - let Vite resolve its peer dependencies from this app
  resolve: { dedupe: ['react', 'react-dom', 'jspdf', 'html-to-image'] }
});
