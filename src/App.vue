<script setup>
import { computed, ref } from 'vue';
import {
  EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, updatePassword
} from 'firebase/auth';
import { useRouter } from 'vue-router';
import { auth, configured } from './firebase.js';
import { account, chatError, isAdmin, myChats, ready, unread } from './session.js';

const router = useRouter();
const email = ref('');
const password = ref('');
const newPassword = ref('');
const error = ref('');
const notice = ref('');
const busy = ref(false);
const settings = ref(false);
const resetMode = ref(false);
const total = computed(() => myChats.value.reduce((sum, chat) => sum + (unread.value[chat.id] || 0), 0));

async function run(work) {
  busy.value = true;
  error.value = notice.value = '';
  try { await work(); } catch (failure) {
    error.value = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(failure.code)
      ? 'Check your email and password.' : failure.message;
  } finally { busy.value = false; }
}

async function login() {
  await run(async () => {
    await signInWithEmailAndPassword(auth, email.value.trim(), password.value);
    password.value = '';
  });
}

async function reset() {
  await run(async () => {
    try { await sendPasswordResetEmail(auth, email.value.trim()); }
    catch (failure) { if (failure.code !== 'auth/user-not-found') throw failure; }
    notice.value = 'If this email has an account, you’ll receive a password reset link.';
  });
}

async function change() {
  await run(async () => {
    await reauthenticateWithCredential(account.value, EmailAuthProvider.credential(account.value.email, password.value));
    await updatePassword(account.value, newPassword.value);
    password.value = newPassword.value = '';
    notice.value = 'Password updated.';
  });
}

async function refreshAccess() {
  await run(async () => {
    const token = await account.value.getIdTokenResult(true);
    notice.value = token.claims.admin === true
      ? 'Administrator access confirmed.'
      : 'This account currently has member access.';
  });
}

async function logout() {
  await run(async () => {
    await signOut(auth);
    settings.value = false;
    password.value = newPassword.value = '';
    await router.push('/');
  });
}
</script>

<template>
  <header class="top">
    <RouterLink class="brand" to="/"><img class="brand-icon" src="/app-icon.png" alt="" width="32" height="32"> BBall Connector</RouterLink>
    <nav v-if="account" aria-label="Account">
      <RouterLink v-if="isAdmin" to="/admin" @click="settings = false">Admin</RouterLink>
      <button class="quiet" type="button" :aria-expanded="settings" @click="settings = !settings; error = notice = ''">Account</button>
      <button class="quiet" type="button" @click="logout">Sign out</button>
    </nav>
  </header>
  <main v-if="!configured" class="login panel">
    <h1>Setup required</h1><p>Add the Firebase web configuration before deploying.</p>
  </main>
  <main v-else-if="!ready" class="login panel" aria-live="polite">Connecting…</main>
  <main v-else-if="!account" class="login panel">
    <h1>{{ resetMode ? 'Reset password' : 'Sign in' }}</h1>
    <p v-if="!resetMode">Use the email address your team administrator invited.</p>
    <form @submit.prevent="resetMode ? reset() : login()">
      <label>Email <input v-model="email" required type="email" autocomplete="email"></label>
      <label v-if="!resetMode">Password <input v-model="password" required type="password" autocomplete="current-password"></label>
      <button :disabled="busy">{{ resetMode ? 'Send reset link' : 'Sign in' }}</button>
      <button type="button" class="secondary" @click="resetMode = !resetMode; error = notice = ''">{{ resetMode ? 'Back to sign in' : 'Forgot password?' }}</button>
    </form>
    <p v-if="error || chatError" class="error" role="alert">{{ error || chatError }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
  </main>
  <div v-else class="layout">
    <aside class="sidebar">
      <div class="sidebar-title"><h2>Chats</h2><span v-if="total" class="badge" aria-live="polite">{{ total }}</span></div>
      <nav aria-label="Chats">
        <RouterLink v-for="chat in myChats" :key="chat.id" :to="'/chats/' + chat.id" @click="settings = false">
          <span>{{ chat.title }}</span><span v-if="unread[chat.id]" class="badge" :aria-label="unread[chat.id] + ' unread messages'">{{ unread[chat.id] }}</span>
        </RouterLink>
      </nav>
      <p v-if="chatError" class="error" role="alert">{{ chatError }}</p>
    </aside>
    <main class="content">
      <section v-if="settings" class="panel settings">
        <h1>Account</h1><p>{{ account.email }}</p>
        <div class="inline">
          <span class="pill">{{ isAdmin ? 'Administrator' : 'Member' }}</span>
          <button type="button" class="secondary" :disabled="busy" @click="refreshAccess">Refresh access</button>
        </div>
        <form @submit.prevent="change">
          <label>Current password <input v-model="password" required type="password" autocomplete="current-password"></label>
          <label>New password <input v-model="newPassword" required type="password" minlength="6" autocomplete="new-password"></label>
          <button :disabled="busy">Change password</button>
        </form>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="notice" role="status">{{ notice }}</p>
      </section>
      <RouterView v-else v-slot="{ Component, route }"><component :is="Component" :key="route.path" /></RouterView>
    </main>
  </div>
</template>
