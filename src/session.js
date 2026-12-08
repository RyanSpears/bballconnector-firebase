import { ref, shallowRef, computed } from 'vue';
import { onIdTokenChanged } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from './firebase.js';

export const account = shallowRef(null);
export const isAdmin = ref(false);
export const ready = ref(!auth);
export const chatError = ref('');
export const allChats = ref([]);
export const unread = ref({});
export const myChats = computed(() => allChats.value.filter((chat) => chat.memberIds.includes(account.value?.uid)));
let unsubscribe = [];
let revision = 0;

if (auth) onIdTokenChanged(auth, async (user) => {
  const current = ++revision;
  if (user?.uid !== account.value?.uid) ready.value = false;
  try {
    const token = user && await user.getIdTokenResult();
    if (current !== revision) return;
    const admin = token?.claims.admin === true;
    if (user?.uid === account.value?.uid && admin === isAdmin.value && ready.value) return;
    unsubscribe.forEach((stop) => stop());
    unsubscribe = [];
    allChats.value = [];
    unread.value = {};
    chatError.value = '';
    account.value = user;
    isAdmin.value = admin;
    if (!user) return;
    const chats = collection(db, 'chats');
    const visible = isAdmin.value ? chats : query(chats, where('memberIds', 'array-contains', user.uid));
    const report = (error) => { chatError.value = error.message; };
    unsubscribe = [
      onSnapshot(visible, (snapshot) => {
        allChats.value = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })).sort((a, b) => (
          (b.latestAt?.toMillis() || 0) - (a.latestAt?.toMillis() || 0) || a.title.localeCompare(b.title)
        ));
      }, report),
      onSnapshot(collection(db, 'users', user.uid, 'chatInbox'), (snapshot) => {
        unread.value = Object.fromEntries(snapshot.docs.map((doc) => [doc.id, doc.data().count]));
      }, report)
    ];
  } catch (error) {
    if (current === revision) {
      if (user?.uid !== account.value?.uid) {
        unsubscribe.forEach((stop) => stop());
        unsubscribe = [];
        account.value = null;
        isAdmin.value = false;
        allChats.value = [];
        unread.value = {};
      }
      chatError.value = error.message;
    }
  } finally {
    if (current === revision) ready.value = true;
  }
});
