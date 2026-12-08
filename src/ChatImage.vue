<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { call } from './firebase.js';

const props = defineProps({ chatId: String, messageId: String });
const container = ref(null);
const url = ref('');
const failed = ref(false);
let observer;
let active = true;
onMounted(() => {
  observer = new IntersectionObserver(async ([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    try {
      const { image } = await call('readImage', { chatId: props.chatId, messageId: props.messageId });
      if (active) url.value = URL.createObjectURL(new Blob([Uint8Array.from(atob(image), (char) => char.charCodeAt(0))], { type: 'image/jpeg' }));
    } catch { if (active) failed.value = true; }
  }, { rootMargin: '240px' });
  observer.observe(container.value);
});
onBeforeUnmount(() => {
  active = false;
  observer?.disconnect();
  if (url.value) URL.revokeObjectURL(url.value);
});
</script>
<template>
  <div ref="container" class="image">
    <a v-if="url" :href="url" target="_blank" rel="noopener"><img :src="url" alt="Image attached to this message"></a>
    <span v-else>{{ failed ? 'Image unavailable' : 'Image attachment' }}</span>
  </div>
</template>
