import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import ChatHome from './ChatHome.vue';
import './style.css';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: ChatHome },
    { path: '/chats/:id', component: () => import('./Chat.vue') },
    { path: '/teams/:id', component: () => import('./Team.vue') },
    { path: '/admin', component: () => import('./Admin.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
});
createApp(App).use(router).mount('#app');
