import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'firebase-firestore',
              test: /[\\/]node_modules[\\/]@firebase[\\/]firestore[\\/]/
            }
          ]
        }
      }
    }
  }
});
