import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // '/apis' e folosit atât de API-ul de backend (GET /apis/3), cât și de ruta SPA
      // /apis/:id (React Router). La navigare client-side nu se face request de rețea,
      // dar la refresh browserul cere /apis/3 ca document HTML — trebuie servit index.html,
      // nu proxy-at spre backend. Cererile fetch ale aplicației trimit mereu Accept: application/json.
      '/apis': {
        target: 'http://localhost:5230',
        changeOrigin: true,
        bypass(req) {
          if (req.headers.accept?.includes('text/html')) {
            return '/index.html';
          }
        },
      },
      '/proxy': 'http://localhost:5230',
      '/health': 'http://localhost:5230',
    },
  },
});
