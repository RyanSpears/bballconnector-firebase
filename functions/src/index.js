import { randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { adelaideGameDate, date, identifier, imageBytes, invalid, label, statistics } from './domain.js';

const app = initializeApp();
const db = getFirestore(app);
const auth = getAuth(app);
const region = 'australia-southeast1';
const teams = db.collection('teams');
const teamNames = db.collection('teamNames');
const players = db.collection('players');
const chats = db.collection('chats');
const callable = (handler, options) => onCall({ region, maxInstances: 5, ...options }, (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return handler(request.data ?? {}, request.auth);
});
const adminOnly = (handler, options) => callable((data, account) => {
  if (account.token.admin !== true) throw new HttpsError('permission-denied', 'System administrator access is required.');
  return handler(data, account);
}, options);

function missing(snapshot, name) {
  if (!snapshot.exists) throw new HttpsError('not-found', name + ' was not found.');
  return snapshot.data();
}

function member(snapshot, account) {
  const chat = missing(snapshot, 'Chat');
  if (!chat.memberIds.includes(account.uid)) throw new HttpsError('permission-denied', 'You are not a member of this chat.');
  return chat;
}

function imageBucket() {
  return getStorage().bucket(process.env.FUNCTIONS_EMULATOR === 'true'
    ? 'demo-bballconnector.firebasestorage.app'
    : app.options.storageBucket || 'bballconnector.firebasestorage.app');
}

function imageFile(chatId, messageId) {
  return imageBucket().file('chat-images/' + chatId + '/' + messageId + '.jpg');
}

const inboxFor = (uid, chatId) => db.doc('users/' + uid + '/chatInbox/' + chatId);
const rows = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const teamNameRef = (name) => teamNames.doc(Buffer.from(name, 'utf8').toString('base64url'));

export const inviteUser = adminOnly(async ({ email, name }) => {
  email = label(email, 254, 'Email').toLowerCase();
  name = label(name, 100, 'Display name');
  try {
    await auth.createUser({ email, displayName: name, password: randomBytes(32).toString('base64url') });
  } catch (error) {
    if (error.code === 'auth/invalid-email') invalid('Enter a valid email address.');
    if (error.code !== 'auth/email-already-exists') throw error;
    const existing = await auth.getUserByEmail(email);
    if (existing.disabled) throw new HttpsError('failed-precondition', 'This account is disabled.');
  }
  return { email };
});

export const listAccounts = adminOnly(async () => {
  const accounts = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    accounts.push(...page.users.filter((user) => !user.disabled).map(({ uid, displayName, email }) => ({
      uid, name: displayName || email || uid, email: email || ''
    })));
    pageToken = page.pageToken;
  } while (pageToken);
  return accounts;
});

export const saveChat = adminOnly(async (data) => {
  const title = label(data.title, 100, 'Chat name');
  if (!Array.isArray(data.memberIds) || data.memberIds.length < 1 || data.memberIds.length > 100) {
    invalid('Choose between 1 and 100 chat members.');
  }
  const memberIds = [...new Set(data.memberIds.map(identifier))];
  const accounts = await auth.getUsers(memberIds.map((uid) => ({ uid })));
  if (accounts.notFound.length || accounts.users.some((user) => user.disabled)) invalid('Choose active accounts.');
  const teamId = data.teamId ? identifier(data.teamId) : null;
  const ref = data.id ? chats.doc(identifier(data.id)) : chats.doc();
  await db.runTransaction(async (tx) => {
    if (teamId) missing(await tx.get(teams.doc(teamId)), 'Team');
    if (data.id) missing(await tx.get(ref), 'Chat');
    tx.set(ref, { title, memberIds, teamId }, { merge: true });
  });
  return { id: ref.id };
});

export const sendMessage = callable(async (data, account) => {
  const chatId = identifier(data.chatId);
  const messageId = identifier(data.messageId);
  if (!/^[0-9a-f-]{36}$/.test(messageId)) invalid('Invalid message ID.');
  const text = label(data.text, 4000, 'Message', true);
  const bytes = data.image ? imageBytes(data.image) : null;
  if (!text && !bytes) invalid('Enter a message or attach an image.');
  const chatRef = chats.doc(chatId);
  const message = chatRef.collection('messages').doc(messageId);
  member(await chatRef.get(), account);
  const existing = await message.get();
  const assertAuthor = (snapshot) => {
    if (snapshot.data().authorId !== account.uid) throw new HttpsError('already-exists', 'Message ID is already in use.');
  };
  if (existing.exists) {
    assertAuthor(existing);
    return { id: messageId };
  }
  if (bytes) {
    try {
      await imageFile(chatId, account.uid + '-' + messageId).save(bytes, {
        resumable: false, contentType: 'image/jpeg', preconditionOpts: { ifGenerationMatch: 0 }
      });
    } catch (error) {
      if (Number(error.code) !== 412) throw error;
    }
  }
  await db.runTransaction(async (tx) => {
    const chat = member(await tx.get(chatRef), account);
    const snapshot = await tx.get(message);
    if (snapshot.exists) return assertAuthor(snapshot);
    tx.create(message, {
      text, hasImage: Boolean(bytes), authorId: account.uid,
      authorName: account.token.name || account.token.email?.split('@')[0] || 'Member',
      createdAt: FieldValue.serverTimestamp()
    });
    tx.update(chatRef, { latestAt: FieldValue.serverTimestamp() });
    for (const uid of chat.memberIds) {
      if (uid === account.uid) continue;
      const inbox = inboxFor(uid, chatId);
      tx.set(inbox, { count: FieldValue.increment(1) }, { merge: true });
      tx.create(inbox.collection('unread').doc(messageId), {});
    }
  });
  return { id: messageId };
});

export const editMessage = callable(async (data, account) => {
  const chat = chats.doc(identifier(data.chatId));
  const ref = chat.collection('messages').doc(identifier(data.messageId));
  const text = label(data.text, 4000, 'Message', true);
  await db.runTransaction(async (tx) => {
    member(await tx.get(chat), account);
    const message = missing(await tx.get(ref), 'Message');
    if (message.authorId !== account.uid) throw new HttpsError('permission-denied', 'You can edit only your own messages.');
    if (!text && !message.hasImage) invalid('Enter a message.');
    if (message.text !== text) tx.update(ref, { text, editedAt: FieldValue.serverTimestamp() });
  });
});

export const markViewed = callable(async (data, account) => {
  const chatId = identifier(data.chatId);
  if (!Array.isArray(data.messageIds) || data.messageIds.length > 50) invalid('Select up to 50 messages.');
  const inbox = inboxFor(account.uid, chatId);
  const refs = [...new Set(data.messageIds.map(identifier))].map((id) => inbox.collection('unread').doc(id));
  await db.runTransaction(async (tx) => {
    member(await tx.get(chats.doc(chatId)), account);
    if (!refs.length) return;
    const receipts = (await tx.getAll(...refs)).filter((receipt) => receipt.exists);
    if (!receipts.length) return;
    for (const receipt of receipts) tx.delete(receipt.ref);
    tx.update(inbox, { count: FieldValue.increment(-receipts.length) });
  });
});

export const readImage = callable(async (data, account) => {
  const chatId = identifier(data.chatId);
  const messageId = identifier(data.messageId);
  const chat = chats.doc(chatId);
  member(await chat.get(), account);
  const message = missing(await chat.collection('messages').doc(messageId).get(), 'Message');
  if (!message.hasImage) throw new HttpsError('not-found', 'There is no image on this message.');
  const [bytes] = await imageFile(chatId, message.authorId + '-' + messageId).download();
  return { image: bytes.toString('base64') };
});

export const getTeam = callable(async (data, account) => {
  const teamId = identifier(data.teamId);
  if (account.token.admin !== true) {
    const snapshot = await chats.where('memberIds', 'array-contains', account.uid).get();
    if (!snapshot.docs.some((doc) => doc.get('teamId') === teamId)) {
      throw new HttpsError('permission-denied', 'You do not have access to this team.');
    }
  }
  const ref = teams.doc(teamId);
  const [team, roster, games] = await Promise.all([
    ref.get(), ref.collection('roster').get(), ref.collection('games').orderBy('startsAt').get()
  ]);
  const teamData = missing(team, 'Team');
  const records = roster.docs.length ? await db.getAll(...roster.docs.map((doc) => players.doc(doc.id))) : [];
  const names = new Map(records.map((doc) => [doc.id, doc.data()]));
  return { ...teamData, id: teamId, roster: rows(roster).map((item) => ({
    ...item, firstName: names.get(item.id)?.firstName, lastName: names.get(item.id)?.lastName
  })), games: rows(games) };
});

export const saveTeam = adminOnly(async (data) => {
  const name = label(data.name, 100, 'Team name');
  const startDate = date(data.startDate);
  const endDate = data.endDate == null || data.endDate === '' ? null : date(data.endDate);
  if (endDate && startDate > endDate) invalid('End date must be on or after the start date.');
  const ref = data.id ? teams.doc(identifier(data.id)) : teams.doc();
  await db.runTransaction(async (tx) => {
    const current = data.id ? missing(await tx.get(ref), 'Team') : null;
    const nameRef = teamNameRef(name);
    const reservation = await tx.get(nameRef);
    // Existing teams may predate the name reservation. Check those records too.
    const matches = await tx.get(teams.where('name', '==', name).limit(2));
    if ((reservation.exists && reservation.get('teamId') !== ref.id) ||
      matches.docs.some((team) => team.id !== ref.id)) {
      throw new HttpsError('already-exists', 'A team with this name already exists.');
    }
    const previousName = current && current.name !== name ? await tx.get(teamNameRef(current.name)) : null;
    if (current) {
      const games = await tx.get(ref.collection('games'));
      if (games.docs.some((game) => {
        const day = adelaideGameDate(game.get('startsAt'));
        return day < startDate || (endDate && day > endDate);
      })) invalid('The season dates must include its scheduled games.');
    }
    if (previousName?.exists && previousName.get('teamId') === ref.id) tx.delete(previousName.ref);
    tx.set(nameRef, { teamId: ref.id });
    tx.set(ref, { name, startDate, endDate });
  });
  return { id: ref.id, name, startDate, endDate };
});

export const deleteTeam = adminOnly(async (data) => {
  const ref = teams.doc(identifier(data.id));
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) return;

    const [linkedChats, roster, games, name] = await Promise.all([
      tx.get(chats.where('teamId', '==', ref.id).limit(1)),
      tx.get(ref.collection('roster').limit(1)),
      tx.get(ref.collection('games').limit(1)),
      tx.get(teamNameRef(snapshot.get('name')))
    ]);
    if (!linkedChats.empty || !roster.empty || !games.empty) {
      throw new HttpsError('failed-precondition', 'A team with linked chats, roster players or scheduled games cannot be deleted.');
    }
    tx.delete(ref);
    if (name.exists && name.get('teamId') === ref.id) tx.delete(name.ref);
  });
});

export const savePlayer = adminOnly(async (data) => {
  const ref = data.id ? players.doc(identifier(data.id)) : players.doc();
  const names = {
    firstName: label(data.firstName, 60, 'First name'),
    lastName: label(data.lastName, 60, 'Last name')
  };
  if (data.id) await ref.update(names);
  else await ref.create({ ...names, rosterCount: 0 });
  return { id: ref.id };
});

export const deletePlayer = adminOnly(async (data) => {
  const ref = players.doc(identifier(data.id));
  await db.runTransaction(async (tx) => {
    const player = missing(await tx.get(ref), 'Player');
    if (player.rosterCount) throw new HttpsError('failed-precondition', 'Remove this player from their rosters before deleting them.');
    tx.delete(ref);
  });
});

export const saveRoster = adminOnly(async (data) => {
  const team = teams.doc(identifier(data.teamId));
  const player = players.doc(identifier(data.playerId));
  const entry = team.collection('roster').doc(player.id);
  const number = data.remove ? '' : label(data.number, 2, 'Jersey number');
  if (!data.remove && !/^\d{1,2}$/.test(number)) invalid('Enter a jersey number from 0 to 99 or 00.');
  const position = data.remove ? '' : label(data.position, 40, 'Position');
  await db.runTransaction(async (tx) => {
    missing(await tx.get(team), 'Team');
    missing(await tx.get(player), 'Player');
    const current = await tx.get(entry);
    if (data.remove) {
      if (!current.exists) return;
      const games = await tx.get(team.collection('games'));
      if (games.docs.some((game) => Object.hasOwn(game.get('stats') || {}, player.id))) {
        throw new HttpsError('failed-precondition', 'This player has game statistics for the team.');
      }
      tx.delete(entry);
      tx.update(player, { rosterCount: FieldValue.increment(-1) });
      return;
    }
    if (!current.exists) {
      const roster = await tx.get(team.collection('roster').limit(100));
      if (roster.size >= 100) invalid('A roster can contain up to 100 players.');
      tx.update(player, { rosterCount: FieldValue.increment(1) });
    }
    tx.set(entry, { number, position });
  });
});

export const saveGame = adminOnly(async (data) => {
  const team = teams.doc(identifier(data.teamId));
  const ref = data.id ? team.collection('games').doc(identifier(data.id)) : team.collection('games').doc();
  const startsAt = data.startsAt;
  if (typeof startsAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(startsAt) ||
    !Number.isFinite(Date.parse(startsAt)) || new Date(startsAt).toISOString() !== startsAt) invalid('Enter a valid game date and time.');
  const value = {
    startsAt, opponent: label(data.opponent, 100, 'Opponent'), venue: label(data.venue, 180, 'Venue')
  };
  await db.runTransaction(async (tx) => {
    const season = missing(await tx.get(team), 'Team');
    const gameDate = adelaideGameDate(startsAt);
    if (gameDate < season.startDate || (season.endDate && gameDate > season.endDate)) invalid('The game must fall within the season dates.');
    if (data.id) {
      missing(await tx.get(ref), 'Game');
      tx.update(ref, value);
    } else tx.create(ref, { ...value, stats: {} });
  });
  return { id: ref.id };
});

export const deleteGame = adminOnly(async (data) => {
  await teams.doc(identifier(data.teamId)).collection('games').doc(identifier(data.id)).delete();
});

export const saveStats = adminOnly(async (data) => {
  const team = teams.doc(identifier(data.teamId));
  const game = team.collection('games').doc(identifier(data.gameId));
  const playerId = identifier(data.playerId);
  const stats = data.remove ? FieldValue.delete() : statistics(data.stats);
  await db.runTransaction(async (tx) => {
    missing(await tx.get(team.collection('roster').doc(playerId)), 'Roster entry');
    missing(await tx.get(game), 'Game');
    tx.update(game, 'stats.' + playerId, stats);
  });
});

export const listPlayers = adminOnly(async () => rows(await players.orderBy('lastName').get()).map(
  ({ id, firstName, lastName }) => ({ id, firstName, lastName })
));

function isLocalReset() {
  return process.env.FUNCTIONS_EMULATOR === 'true' &&
    (app.options.projectId || process.env.GCLOUD_PROJECT) === 'demo-bballconnector' &&
    /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') &&
    /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.STORAGE_EMULATOR_HOST || '');
}

let resettingData = false;
export const deleteDevelopmentData = adminOnly(async ({ confirm }) => {
  if (!isLocalReset()) {
    throw new HttpsError('failed-precondition', 'Data reset is available only on the local BBall Connector emulators.');
  }
  if (confirm !== 'DELETE DATA') invalid('Confirm the data reset to continue.');
  if (resettingData) throw new HttpsError('failed-precondition', 'A data reset is already running.');
  resettingData = true;
  try {
    // Inbox counters and receipts are chat data. Keep the user documents and Auth accounts.
    const userRefs = await db.collection('users').listDocuments();
    for (const user of userRefs) await db.recursiveDelete(user.collection('chatInbox'));
    for (const collection of [chats, teams, teamNames, players]) await db.recursiveDelete(collection);
    const [files] = await imageBucket().getFiles({ prefix: 'chat-images/' });
    for (const file of files) await file.delete({ ignoreNotFound: true });
    return { deleted: true };
  } catch (error) {
    console.error('Development data reset failed', error);
    throw new HttpsError('internal', 'The reset could not finish. Some data may already have been deleted. You can retry.');
  } finally {
    resettingData = false;
  }
}, { timeoutSeconds: 300 });
