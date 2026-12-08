<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { call, db } from './firebase.js';
import { account, myChats, unread } from './session.js';
import { prepareImage } from './images.js';
import ChatImage from './ChatImage.vue';

const chatId = useRoute().params.id;
const chat = computed(() => myChats.value.find((item) => item.id === chatId));
const messageLimit = ref(40);
const messages = ref([]);
const loading = ref(true);
const error = ref('');
const readError = ref('');
const streamError = ref('');
const newMessages = ref(false);
const scroll = ref(null);
const input = ref(null);
const draft = ref('');
const image = ref(null);
const busy = ref(false);
const preparing = ref(false);
const editing = ref(null);
const editText = ref('');
let stop;
let observer;
let timer;
let pendingId;
let viewRequest = false;
let active = true;
const elements = new Map();
const visible = new Set();
const seen = new Set();
const format = new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Australia/Adelaide'
});

function watchMessages() {
  stop?.();
  messages.value = [];
  streamError.value = '';
  newMessages.value = false;
  visible.clear();
  if (!chat.value) return;
  loading.value = true;
  let initial = true;
  stop = onSnapshot(query(collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'desc'), limit(messageLimit.value)), async (snapshot) => {
    const element = scroll.value;
    const atBottom = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 100;
    const added = !initial && snapshot.docChanges().some((change) => change.type === 'added');
    messages.value = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })).reverse();
    loading.value = false;
    await nextTick();
    if (!scroll.value) return;
    if ((initial && messageLimit.value === 40 && !unread.value[chatId]) || (!initial && atBottom)) {
      scrollToLatest();
    } else if (added) {
      newMessages.value = true;
    }
    initial = false;
    scheduleViewed();
  }, (failure) => {
    loading.value = false;
    streamError.value = failure.message;
  });
}
watch([() => Boolean(chat.value), messageLimit], watchMessages, { immediate: true });

function scrollToLatest() {
  if (scroll.value) scroll.value.scrollTop = scroll.value.scrollHeight;
  newMessages.value = false;
}

function track(id, element) {
  const previous = elements.get(id);
  if (previous === element) return;
  if (previous) observer?.unobserve(previous);
  if (element) {
    elements.set(id, element);
    observer?.observe(element);
  } else {
    elements.delete(id);
    visible.delete(id);
  }
}

function scheduleViewed() {
  if (!active || document.visibilityState !== 'visible' || viewRequest || !visible.size || !unread.value[chatId]) return;
  clearTimeout(timer);
  timer = setTimeout(markViewed, 400);
}

async function markViewed() {
  if (!chat.value || document.visibilityState !== 'visible') return;
  const ids = messages.value.filter((item) => visible.has(item.id) && !seen.has(item.id) &&
    item.authorId !== account.value?.uid).slice(0, 50).map((item) => item.id);
  if (!ids.length) return;
  viewRequest = true;
  let succeeded = false;
  try {
    await call('markViewed', { chatId, messageIds: ids });
    ids.forEach((id) => seen.add(id));
    readError.value = '';
    succeeded = true;
  } catch (failure) {
    readError.value = 'Unread count could not be updated. ' + failure.message;
  } finally {
    viewRequest = false;
    if (succeeded) scheduleViewed();
  }
}

watch(() => unread.value[chatId], scheduleViewed);
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const id = entry.target.dataset.message;
      if (entry.isIntersecting) visible.add(id);
      else visible.delete(id);
    }
    scheduleViewed();
  }, { threshold: [0] });
  for (const element of elements.values()) observer.observe(element);
  document.addEventListener('visibilitychange', scheduleViewed);
});
onBeforeUnmount(() => {
  active = false;
  clearTimeout(timer);
  stop?.();
  observer?.disconnect();
  document.removeEventListener('visibilitychange', scheduleViewed);
});

async function selectImage(event) {
  const file = event.target.files[0];
  image.value = null;
  pendingId = null;
  if (!file) return;
  error.value = '';
  preparing.value = true;
  try {
    const blob = await prepareImage(file);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let index = 0; index < bytes.length; index += 8192) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
    }
    image.value = { name: file.name, encoded: btoa(binary) };
  } catch (failure) {
    error.value = failure.message;
    event.target.value = '';
  } finally {
    preparing.value = false;
  }
}

async function send() {
  error.value = '';
  busy.value = true;
  pendingId ??= crypto.randomUUID();
  try {
    await call('sendMessage', { chatId, messageId: pendingId, text: draft.value, image: image.value?.encoded || null });
    draft.value = '';
    image.value = null;
    pendingId = null;
    input.value.value = '';
    await nextTick();
    if (scroll.value) scroll.value.scrollTop = scroll.value.scrollHeight;
  } catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}

async function saveEdit() {
  busy.value = true;
  error.value = '';
  try {
    await call('editMessage', { chatId, messageId: editing.value, text: editText.value });
    editing.value = null;
  } catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}
</script>
<template>
  <section v-if="chat" class="panel thread">
    <header class="section-head">
      <div class="inline"><h1>{{ chat.title }}</h1><span v-if="unread[chatId]" class="badge">{{ unread[chatId] }} unread</span></div>
      <RouterLink v-if="chat.teamId" :to="'/teams/' + chat.teamId">Team roster &amp; games</RouterLink>
    </header>
    <div v-if="streamError" role="alert" class="error">
      Live messages disconnected. {{ streamError }}
      <button type="button" class="secondary" @click="watchMessages">Reconnect</button>
    </div>
    <div ref="scroll" class="message-list" aria-label="Messages">
      <p v-if="loading">Loading messages…</p>
      <p v-else-if="!messages.length">Start the conversation with a message.</p>
      <button v-if="messages.length >= messageLimit" class="secondary" @click="messageLimit += 40">Load older messages</button>
      <article v-for="message in messages" :key="message.id" :data-message="message.id"
        :ref="element => track(message.id, element)" :class="{ own: message.authorId === account.uid }">
        <header>
          <strong>{{ message.authorName }}</strong>
          <time v-if="message.createdAt">{{ format.format(message.createdAt.toDate()) }}</time>
          <span v-if="message.editedAt">Edited</span>
          <button v-if="message.authorId === account.uid && editing !== message.id" class="text-button" type="button"
            @click="editing = message.id; editText = message.text">Edit</button>
        </header>
        <form v-if="editing === message.id" @submit.prevent="saveEdit">
          <label>Message <textarea v-model="editText" maxlength="4000"></textarea></label>
          <div class="inline"><button :disabled="busy">Save edit</button><button type="button" class="secondary" @click="editing = null">Cancel</button></div>
        </form>
        <p v-else-if="message.text" class="message-text">{{ message.text }}</p>
        <ChatImage v-if="message.hasImage" :chat-id="chatId" :message-id="message.id" />
      </article>
    </div>
    <div v-if="newMessages" role="status">
      <button type="button" class="secondary" @click="scrollToLatest">Jump to new messages</button>
    </div>
    <form class="composer" @submit.prevent="send">
      <label>Message <textarea v-model="draft" rows="2" maxlength="4000" :disabled="busy" @input="pendingId = null"></textarea></label>
      <div class="inline composer-actions">
        <label class="file-label">Image <input ref="input" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif" :disabled="busy || preparing" @change="selectImage"></label>
        <button :disabled="busy || preparing || (!draft.trim() && !image)">{{ busy ? 'Sending…' : 'Send' }}</button>
      </div>
      <p v-if="preparing" role="status">Resizing image…</p>
      <p v-if="error || readError" role="alert" class="error">{{ error || readError }}</p>
    </form>
  </section>
  <section v-else class="panel empty"><h1>Chat</h1><p>Select a chat you’re a member of.</p></section>
</template>
