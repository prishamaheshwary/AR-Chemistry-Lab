import { geminiServer } from './geminiServer.js';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const optionalXrBlocksStub = fileURLToPath(
  new URL('./src/vendor/optionalXrBlocksStub.js', import.meta.url),
);

export default defineConfig({
  plugins: [geminiServer],
  server: {
    host: true,
  },
  optimizeDeps: {
    // These XR Blocks integrations are optional and are not used by this lab.
    exclude: [
      'openai',
      '@mediapipe/tasks-audio',
      '@mediapipe/tasks-vision',
      '@sparkjsdev/spark',
      'three-pathfinding',
      'troika-three-text',
    ],
  },
  resolve: {
    alias: {
      openai: optionalXrBlocksStub,
      '@mediapipe/tasks-audio': optionalXrBlocksStub,
      '@mediapipe/tasks-vision': optionalXrBlocksStub,
      '@sparkjsdev/spark': optionalXrBlocksStub,
      'troika-three-text': optionalXrBlocksStub,
    },
  },
  build: {
    rollupOptions: {
      // XR Blocks supports OpenAI as an optional backend. This prototype uses
      // the local Gemini endpoint, so do not bundle OpenAI.
      external: [
        'openai',
        '@mediapipe/tasks-audio',
        '@mediapipe/tasks-vision',
        '@sparkjsdev/spark',
        'three-pathfinding',
        'troika-three-text',
      ],
    },
  },
});
