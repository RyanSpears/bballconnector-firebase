<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, call, db, local } from './firebase.js';
import { allChats, isAdmin } from './session.js';

const tabs = ['Chats', 'Teams', 'Players', 'Accounts'];
const tab = ref('Chats');
const error = ref('');
const notice = ref('');
const busy = ref(false);
const resetDialog = ref(null);
const teams = ref([]);
const players = ref([]);
const accounts = ref([]);
const chat = ref(null);
const team = ref(null);
const player = ref(null);
const invitation = ref({ name: '', email: '' });
const stop = [];

async function refreshAccounts() {
  accounts.value = (await call('listAccounts')).sort((a, b) => a.name.localeCompare(b.name));
}

onMounted(async () => {
  if (!isAdmin.value) return;
  for (const [name, field, target] of [['teams', 'name', teams], ['players', 'lastName', players]]) {
    stop.push(onSnapshot(query(collection(db, name), orderBy(field)),
      (snapshot) => { target.value = snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })); },
      (failure) => { error.value = failure.message; }));
  }
  try { await refreshAccounts(); } catch (failure) { error.value = failure.message; }
});
onBeforeUnmount(() => stop.forEach((unsubscribe) => unsubscribe()));

async function run(action) {
  error.value = notice.value = '';
  busy.value = true;
  try { await action(); } catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}
function save(action, form, onSaved) {
  return run(async () => {
    const saved = await call(action, { ...form.value, id: form.value.id || null });
    onSaved?.(saved);
    form.value = null;
    notice.value = 'Saved.';
  });
}
const saveChat = () => save('saveChat', chat);
const saveTeam = () => save('saveTeam', team, (saved) => {
  teams.value = [...teams.value.filter((item) => item.id !== saved.id), saved]
    .sort((a, b) => a.name.localeCompare(b.name));
});
const savePlayer = () => save('savePlayer', player);
function editChat(value) {
  chat.value = value ? { id: value.id, title: value.title, teamId: value.teamId || '', memberIds: [...value.memberIds] }
    : { title: '', teamId: '', memberIds: [] };
}
async function invite() {
  await run(async () => {
    const { email } = await call('inviteUser', invitation.value);
    await refreshAccounts();
    try { await sendPasswordResetEmail(auth, email); }
    catch (failure) { throw new Error('Account is ready, but the setup email could not be sent. Use Send setup link to retry. ' + failure.message); }
    invitation.value = { name: '', email: '' };
    notice.value = 'Password setup link sent to ' + email + '.';
  });
}
async function setupLink(email) {
  await run(async () => {
    await sendPasswordResetEmail(auth, email);
    notice.value = 'Password setup link sent to ' + email + '.';
  });
}
function deleteData() {
  resetDialog.value.close();
  return run(async () => {
    await call('deleteDevelopmentData', { confirm: 'DELETE DATA' }, { timeout: 310000 });
    chat.value = team.value = player.value = null;
    notice.value = 'Development data deleted. User accounts were kept.';
  });
}

function removePlayer(value) {
  if (!confirm('Delete ' + value.firstName + ' ' + value.lastName + '?')) return;
  run(async () => {
    await call('deletePlayer', { id: value.id });
    if (player.value?.id === value.id) player.value = null;
    notice.value = 'Player deleted.';
  });
}

function removeTeam(value) {
  if (!confirm('Delete the team “' + value.name + '”?')) return;
  run(async () => {
    await call('deleteTeam', { id: value.id });
    teams.value = teams.value.filter((item) => item.id !== value.id);
    if (team.value?.id === value.id) team.value = null;
    notice.value = 'Team deleted.';
  });
}
</script>
<template>
  <section v-if="!isAdmin" class="panel"><h1>Administration</h1><p>System administrator access is required.</p></section>
  <section v-else class="panel">
    <div class="section-head">
      <h1>Administration</h1>
      <button v-if="local" type="button" class="danger" :disabled="busy" @click="resetDialog.showModal()">Delete Data</button>
    </div>
    <dialog v-if="local" ref="resetDialog" class="panel reset-dialog" aria-labelledby="reset-title" aria-describedby="reset-description">
      <h2 id="reset-title">Delete all development data?</h2>
      <p id="reset-description">This permanently deletes all chats, messages, images, unread counts, teams, players, schedules and statistics in the local emulators. User accounts and administrator roles will be kept.</p>
      <form method="dialog">
        <div class="inline">
          <button class="secondary" autofocus>Cancel</button>
          <button type="button" class="danger" :disabled="busy" @click="deleteData">Delete Data</button>
        </div>
      </form>
    </dialog>
    <nav class="tabs" aria-label="Administration sections">
      <button v-for="name in tabs" :key="name" :aria-pressed="tab === name" @click="tab = name; notice = error = ''">{{ name }}</button>
    </nav>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="tab === 'Chats'">
      <div class="section-head"><h2>Chats</h2><button @click="editChat()">Create chat</button></div>
      <form v-if="chat" class="subform" @submit.prevent="saveChat">
        <label>Chat name <input v-model="chat.title" required maxlength="100"></label>
        <label>Team
          <select v-model="chat.teamId"><option value="">No team</option>
            <option v-for="season in teams" :key="season.id" :value="season.id">{{ season.name }} ({{ season.startDate }})</option>
          </select>
        </label>
        <fieldset><legend>Members</legend>
          <p v-if="!accounts.length">Invite accounts before creating a chat.</p>
          <label v-for="person in accounts" :key="person.uid" class="check">
            <input v-model="chat.memberIds" type="checkbox" :value="person.uid"> {{ person.name }} <small v-if="person.email && person.name !== person.email">{{ person.email }}</small>
          </label>
        </fieldset>
        <div class="inline"><button :disabled="busy || !chat.memberIds.length">Save chat</button><button type="button" class="secondary" @click="chat = null">Cancel</button></div>
      </form>
      <ul class="records">
        <li v-for="item in allChats" :key="item.id"><span>{{ item.title }} · {{ item.memberIds.length }} members</span><button class="secondary" @click="editChat(item)">Edit</button></li>
      </ul>
    </template>
    <template v-else-if="tab === 'Teams'">
      <div class="section-head"><h2>Teams</h2><button @click="team = { name: '', startDate: '', endDate: '' }">Create team</button></div>
      <form v-if="team" class="subform" @submit.prevent="saveTeam">
        <label>Team name <input v-model="team.name" required maxlength="100"></label>
        <label>Start date <input v-model="team.startDate" required type="date"></label>
        <label>End date (optional) <input v-model="team.endDate" type="date" :min="team.startDate"></label>
        <div class="inline"><button :disabled="busy">Save team</button><button type="button" class="secondary" @click="team = null">Cancel</button></div>
      </form>
      <ul class="records">
        <li v-for="item in teams" :key="item.id">
          <RouterLink :to="'/teams/' + item.id">{{ item.name }} · {{ item.startDate }}{{ item.endDate ? ' to ' + item.endDate : ' onwards' }}</RouterLink>
          <div class="inline">
            <button class="secondary" :disabled="busy" @click="team = { ...item }">Edit season</button>
            <button class="secondary" :disabled="busy" @click="removeTeam(item)">Delete</button>
          </div>
        </li>
      </ul>
    </template>
    <template v-else-if="tab === 'Players'">
      <div class="section-head"><h2>Players</h2><button @click="player = { firstName: '', lastName: '' }">Create player</button></div>
      <p>Assign jersey numbers and positions when adding a player to a team roster.</p>
      <form v-if="player" class="subform" @submit.prevent="savePlayer">
        <label>First name <input v-model="player.firstName" required maxlength="60"></label>
        <label>Last name <input v-model="player.lastName" required maxlength="60"></label>
        <div class="inline"><button :disabled="busy">Save player</button><button type="button" class="secondary" @click="player = null">Cancel</button></div>
      </form>
      <ul class="records">
        <li v-for="item in players" :key="item.id"><span>{{ item.firstName }} {{ item.lastName }}</span>
          <div class="inline"><button class="secondary" @click="player = { ...item }">Edit</button><button class="secondary" :disabled="busy" @click="removePlayer(item)">Delete</button></div>
        </li>
      </ul>
    </template>
    <template v-else>
      <h2>Invite user</h2>
      <form class="subform" @submit.prevent="invite">
        <label>Display name <input v-model="invitation.name" required maxlength="100"></label>
        <label>Email <input v-model="invitation.email" required type="email" maxlength="254"></label>
        <button :disabled="busy">Send invitation</button>
      </form>
      <ul class="records"><li v-for="person in accounts" :key="person.uid"><span>{{ person.name }} <small v-if="person.email !== person.name">{{ person.email }}</small></span>
        <button v-if="person.email" class="secondary" :disabled="busy" @click="setupLink(person.email)">Send setup link</button>
      </li></ul>
    </template>
  </section>
</template>
