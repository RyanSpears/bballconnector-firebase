import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, initializeFirestore, limit, onSnapshot, orderBy, query, setDoc, terminate } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const clients = [];
let admin, member, guest;
before(async () => {
  execFileSync(process.execPath, ['scripts/accounts.mjs'], { stdio: 'ignore' });
  [admin, member, guest] = await Promise.all(['admin', 'member', 'guest'].map(async (name) => {
    const app = initializeApp({ apiKey: 'demo-key', projectId: 'demo-bballconnector' }, name);
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099');
    const db = initializeFirestore(app, { experimentalForceLongPolling: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8085);
    const functions = getFunctions(app, 'australia-southeast1');
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    clients.push({ app, db });
    const { user } = await signInWithEmailAndPassword(auth, name + '@example.test', 'LocalOnly123!');
    return { db, uid: user.uid, call: async (action, data) => (await httpsCallable(functions, action)(data)).data };
  }));
});
after(async () => {
  for (const { app, db } of clients) {
    await terminate(db);
    await deleteApp(app);
  }
});

test('team membership, chat isolation, idempotent messages and counts, image access, and stats', async () => {
  const { id: teamId } = await admin.call('saveTeam', { name: 'Local team', startDate: '2026-01-01' });
  const { id: playerId } = await admin.call('savePlayer', { firstName: 'Test', lastName: 'Player' });
  await admin.call('saveRoster', { teamId, playerId, number: '00', position: 'Guard' });
  const { id: gameId } = await admin.call('saveGame', {
    teamId, opponent: 'Visiting team', venue: 'Court 1', startsAt: '2026-07-08T09:30:00.000Z'
  });
  await assert.rejects(admin.call('saveTeam', {
    id: teamId, name: 'Local team', startDate: '2026-01-01', endDate: '2026-06-30'
  }), { code: 'functions/invalid-argument' });
  const line = { fgm: 3, fga: 6, ftm: 1, fta: 2, assists: 5, rebounds: 4, fouls: 2, turnovers: 1 };
  await admin.call('saveStats', { teamId, gameId, playerId, stats: line });
  await assert.rejects(member.call('saveStats', { teamId, gameId, playerId, stats: line }), { code: 'functions/permission-denied' });
  await assert.rejects(member.call('getTeam', { teamId }), { code: 'functions/permission-denied' });
  const { id: chatId } = await admin.call('saveChat', { title: 'Team chat', memberIds: [admin.uid, member.uid], teamId });
  const team = await member.call('getTeam', { teamId });
  assert.equal(team.endDate, null);
  assert.equal(team.roster[0].number, '00');
  assert.deepEqual(team.games[0].stats[playerId], line);
  await assert.rejects(guest.call('getTeam', { teamId }), { code: 'functions/permission-denied' });
  const messageId = randomUUID();
  const image = Buffer.from([255, 216, 255, 255, 217]).toString('base64');
  const message = { chatId, messageId, text: 'Game tomorrow', image };
  await admin.call('sendMessage', message);
  await admin.call('sendMessage', message);
  const messageRef = doc(member.db, 'chats', chatId, 'messages', messageId);
  const inbox = doc(member.db, 'users', member.uid, 'chatInbox', chatId);
  assert.equal((await getDoc(messageRef)).data().text, message.text);
  assert.equal((await getDoc(inbox)).data().count, 1);
  await assert.rejects(getDoc(doc(guest.db, 'chats', chatId, 'messages', messageId)), { code: 'permission-denied' });
  await assert.rejects(setDoc(inbox, { count: 99 }), { code: 'permission-denied' });
  await assert.rejects(member.call('editMessage', { chatId, messageId, text: 'Changed' }), { code: 'functions/permission-denied' });
  assert.equal((await member.call('readImage', { chatId, messageId })).image, image);
  await assert.rejects(guest.call('readImage', { chatId, messageId }), { code: 'functions/permission-denied' });
  await admin.call('editMessage', { chatId, messageId, text: 'Updated' });
  assert.equal((await getDoc(inbox)).data().count, 1);
  await member.call('markViewed', { chatId, messageIds: [messageId] });
  await member.call('markViewed', { chatId, messageIds: [messageId] });
  assert.equal((await getDoc(inbox)).data().count, 0);
});

test('an already open chat receives another member’s new post', async () => {
  const { id: chatId } = await admin.call('saveChat', {
    title: 'Live delivery', memberIds: [admin.uid, member.uid]
  });
  const messageId = randomUUID();
  const messages = query(collection(member.db, 'chats', chatId, 'messages'), orderBy('createdAt', 'desc'), limit(40));
  let stop;
  let timer;
  try {
    const received = await new Promise((resolve, reject) => {
      let sent = false;
      timer = setTimeout(() => reject(new Error('Timed out waiting for the live message.')), 15000);
      stop = onSnapshot(messages, { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache) return;
        if (!sent) {
          sent = true;
          admin.call('sendMessage', { chatId, messageId, text: 'Live message' }).catch(reject);
        }
        const message = snapshot.docs.find((entry) => entry.id === messageId);
        if (message) resolve(message.data());
      }, reject);
    });
    assert.equal(received.text, 'Live message');
    assert.equal(received.authorId, admin.uid);
  } finally {
    clearTimeout(timer);
    stop?.();
  }
});

test('team names are unique and only unused teams can be deleted', async () => {
  const season = { name: 'Unique team', startDate: '2026-01-01' };
  const attempts = await Promise.allSettled([
    admin.call('saveTeam', season), admin.call('saveTeam', season)
  ]);
  assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(attempts.find(({ status }) => status === 'rejected').reason.code, 'functions/already-exists');
  const { id } = attempts.find(({ status }) => status === 'fulfilled').value;
  await admin.call('saveTeam', { ...season, id, endDate: '2026-12-31' });
  await assert.rejects(member.call('deleteTeam', { id }), { code: 'functions/permission-denied' });
  await admin.call('deleteTeam', { id });
  const recreated = await admin.call('saveTeam', season);
  assert.notEqual(recreated.id, id);
  await admin.call('saveChat', {
    title: 'Linked team chat', memberIds: [admin.uid], teamId: recreated.id
  });
  await assert.rejects(admin.call('deleteTeam', { id: recreated.id }), { code: 'functions/failed-precondition' });
});

test('development reset requires admin confirmation and preserves accounts', async () => {
  const confirm = 'DELETE DATA';
  const before = await admin.call('listAccounts');
  const { id: teamId } = await admin.call('saveTeam', { name: 'Reset test', startDate: '2026-01-01' });
  const { id: chatId } = await admin.call('saveChat', {
    title: 'Reset test', memberIds: [admin.uid, member.uid], teamId
  });
  await admin.call('sendMessage', { chatId, messageId: randomUUID(), text: 'Remove this message' });
  const inbox = doc(member.db, 'users', member.uid, 'chatInbox', chatId);

  await assert.rejects(member.call('deleteDevelopmentData', { confirm }), { code: 'functions/permission-denied' });
  await assert.rejects(admin.call('deleteDevelopmentData', {}), { code: 'functions/invalid-argument' });
  assert.equal((await getDoc(inbox)).data().count, 1);
  await admin.call('deleteDevelopmentData', { confirm });
  assert.equal((await getDoc(doc(admin.db, 'teams', teamId))).exists(), false);
  assert.equal((await getDoc(doc(admin.db, 'chats', chatId))).exists(), false);
  assert.equal((await getDoc(inbox)).exists(), false);
  assert.deepEqual(await admin.call('listAccounts'), before);
});
