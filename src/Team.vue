<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { call } from './firebase.js';
import { isAdmin } from './session.js';
import { adelaideInstant, gameTime, localInput, today } from './teamDates.js';

const teamId = useRoute().params.id;
const team = ref(null);
const players = ref([]);
const error = ref('');
const busy = ref(false);
const loading = ref(true);
const gameForm = ref(null);
const rosterForm = ref(null);
const statsForm = ref(null);
const section = ref('Upcoming');
const fields = [
  ['fgm', 'FGM'], ['fga', 'FGA'], ['ftm', 'FTM'], ['fta', 'FTA'],
  ['assists', 'Assists'], ['rebounds', 'Rebounds'], ['fouls', 'Fouls'], ['turnovers', 'Turnovers']
];
const games = computed(() => (team.value?.games || []).filter((game) =>
  (Date.parse(game.startsAt) >= Date.now()) === (section.value === 'Upcoming')));
const available = computed(() => players.value.filter((player) => !team.value.roster.some((member) => member.id === player.id)));
const editingGame = computed(() => team.value?.games.find((game) => game.id === statsForm.value?.gameId));
const name = ({ firstName, lastName }) => firstName + ' ' + lastName;

async function reload() {
  team.value = await call('getTeam', { teamId });
}

onMounted(async () => {
  try {
    await reload();
    if (isAdmin.value) players.value = await call('listPlayers');
  } catch (failure) { error.value = failure.message; }
  finally { loading.value = false; }
});

async function apply(action, data, after) {
  error.value = '';
  busy.value = true;
  try {
    await call(action, { ...data, teamId });
    await reload();
    after?.();
  } catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}

function editGame(game) {
  gameForm.value = game ? { ...game, when: localInput(game.startsAt) } : { opponent: '', venue: '', when: '' };
}
async function saveGame() {
  try {
    const { id, opponent, venue, when } = gameForm.value;
    const startsAt = adelaideInstant(when);
    await apply('saveGame', { id: id || null, opponent, venue, startsAt }, () => {
      section.value = Date.parse(startsAt) >= Date.now() ? 'Upcoming' : 'Past';
      gameForm.value = null;
    });
  } catch (failure) { error.value = failure.message; }
}
function editRoster(player) {
  rosterForm.value = player ? { playerId: player.id, number: player.number, position: player.position, existing: true }
    : { playerId: '', number: '', position: '', existing: false };
}
function editStats(game, playerId = '') {
  const line = game.stats[playerId] || {};
  statsForm.value = {
    gameId: game.id, playerId, stats: Object.fromEntries(fields.map(([key]) => [key, line[key] ?? 0]))
  };
}
function deleteGame(game) {
  if (confirm('Delete this game and its statistics?')) apply('deleteGame', { id: game.id });
}
</script>
<template>
  <p v-if="loading" class="panel">Loading team…</p>
  <p v-if="error" class="error panel" role="alert">{{ error }}</p>
  <div v-if="team" class="team-page">
    <section class="panel section-head">
      <div><h1>{{ team.name }}</h1><p>Season {{ team.startDate }}{{ team.endDate ? ' to ' + team.endDate : ' onwards' }}</p></div>
      <span v-if="team.endDate && team.endDate < today()" class="pill">Season ended</span>
    </section>
    <section class="panel">
      <header class="section-head"><h2>Roster</h2><button v-if="isAdmin" @click="editRoster()">Add player</button></header>
      <form v-if="rosterForm" class="subform" @submit.prevent="apply('saveRoster', rosterForm, () => rosterForm = null)">
        <label v-if="!rosterForm.existing">Player
          <select v-model="rosterForm.playerId" required>
            <option value="" disabled>Select a player</option>
            <option v-for="player in available" :key="player.id" :value="player.id">{{ name(player) }}</option>
          </select>
        </label>
        <label>Jersey number <input v-model="rosterForm.number" required inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2"></label>
        <label>Position <input v-model="rosterForm.position" required maxlength="40" placeholder="e.g. Point guard"></label>
        <div class="inline"><button :disabled="busy">Save roster entry</button><button type="button" class="secondary" @click="rosterForm = null">Cancel</button></div>
      </form>
      <p v-if="!team.roster.length">The roster is empty.</p>
      <div v-else class="table-wrap"><table>
        <thead><tr><th>No.</th><th>Player</th><th>Position</th><th v-if="isAdmin">Actions</th></tr></thead>
        <tbody><tr v-for="player in team.roster" :key="player.id">
          <td>{{ player.number }}</td><td>{{ name(player) }}</td><td>{{ player.position }}</td>
          <td v-if="isAdmin"><button class="text-button" @click="editRoster(player)">Edit</button>
            <button class="text-button" :disabled="busy" @click="apply('saveRoster', { playerId: player.id, remove: true }, () => rosterForm = null)">Remove</button></td>
        </tr></tbody>
      </table></div>
    </section>
    <section class="panel">
      <header class="section-head"><h2>Schedule</h2><button v-if="isAdmin" @click="editGame()">Add game</button></header>
      <form v-if="gameForm" class="subform" @submit.prevent="saveGame">
        <label>Opponent <input v-model="gameForm.opponent" required maxlength="100"></label>
        <label>Venue <input v-model="gameForm.venue" required maxlength="180"></label>
        <label>Date and time in Adelaide <input v-model="gameForm.when" required type="datetime-local"></label>
        <div class="inline"><button :disabled="busy">Save game</button><button type="button" class="secondary" @click="gameForm = null">Cancel</button></div>
      </form>
      <div class="tabs" aria-label="Schedule filter">
        <button v-for="tab in ['Upcoming', 'Past']" :key="tab" :aria-pressed="section === tab" @click="section = tab">{{ tab }}</button>
      </div>
      <p v-if="!games.length">No {{ section.toLowerCase() }} games.</p>
      <article v-for="game in games" :key="game.id" class="game">
        <header class="section-head">
          <div><h3>vs {{ game.opponent }}</h3><p>{{ gameTime.format(new Date(game.startsAt)) }} · {{ game.venue }}</p></div>
          <div v-if="isAdmin" class="inline">
            <button class="secondary" @click="editGame(game)">Edit game</button>
            <button class="secondary" :disabled="busy" @click="deleteGame(game)">Delete game</button>
            <button :disabled="!team.roster.length" @click="editStats(game)">Enter stats</button>
          </div>
        </header>
        <form v-if="statsForm?.gameId === game.id" class="subform" @submit.prevent="apply('saveStats', statsForm, () => statsForm = null)">
          <label>Player
            <select v-model="statsForm.playerId" required @change="editStats(editingGame, statsForm.playerId)">
              <option value="" disabled>Select a player</option>
              <option v-for="player in team.roster" :key="player.id" :value="player.id">{{ name(player) }}</option>
            </select>
          </label>
          <div class="stat-grid">
            <label v-for="[key, title] in fields" :key="key">{{ title }}
              <input v-model.number="statsForm.stats[key]" required type="number" min="0" step="1">
            </label>
          </div>
          <div class="inline"><button :disabled="busy">Save stats</button><button type="button" class="secondary" @click="statsForm = null">Cancel</button></div>
        </form>
        <div v-if="Object.keys(game.stats).length" class="table-wrap"><table>
          <thead><tr><th>Player</th><th v-for="[key, title] in fields" :key="key">{{ title }}</th><th v-if="isAdmin">Actions</th></tr></thead>
          <tbody><template v-for="player in team.roster" :key="player.id">
            <tr v-if="game.stats[player.id]">
              <td>{{ name(player) }}</td><td v-for="[key] in fields" :key="key">{{ game.stats[player.id][key] }}</td>
              <td v-if="isAdmin"><button class="text-button" @click="editStats(game, player.id)">Edit</button>
                <button class="text-button" :disabled="busy" @click="apply('saveStats', { gameId: game.id, playerId: player.id, remove: true }, () => statsForm = null)">Remove</button></td>
            </tr>
          </template></tbody>
        </table></div>
      </article>
    </section>
  </div>
</template>
