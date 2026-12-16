import { createRouter, createWebHistory } from "vue-router";
import AppView from "./views/AppView.vue";
import LoginView from "./views/LoginView.vue";
import WelcomeView from "./views/WelcomeView.vue";
import InviteView from "./views/InviteView.vue";
import PrivacyView from "./views/PrivacyView.vue";
import TermsView from "./views/TermsView.vue";
import { site } from "./config.js";
import { session, loadSession, homeFor, rememberInvite } from "./session.js";

const app = { component: AppView, meta: { title: site.name, requiresAuth: true, requiresName: true } };

const routes = [
  { path: "/", name: "home", ...app },
  { path: "/b/:boxId/:channelId?", name: "box", ...app },
  { path: "/dm/:dmId?", name: "dm", ...app },
  { path: "/invite/:code", name: "invite", component: InviteView, meta: { title: `Invite | ${site.name}`, requiresAuth: true, requiresName: true } },
  { path: "/login", name: "login", component: LoginView, meta: { title: `Sign in | ${site.name}`, guestOnly: true } },
  { path: "/welcome", name: "welcome", component: WelcomeView, meta: { title: `Choose your name | ${site.name}`, requiresAuth: true } },
  { path: "/privacy", component: PrivacyView, meta: { title: `Privacy policy | ${site.name}` } },
  { path: "/terms", component: TermsView, meta: { title: `Terms and conditions | ${site.name}` } },
  { path: "/:pathMatch(.*)*", redirect: "/" },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  await loadSession();
  const user = session.user;

  // Keep an invite link while the person signs in or picks a name
  if (to.name === "invite" && (!user || !user.displayName)) rememberInvite(String(to.params.code));

  if (to.meta.requiresAuth && !user) return { name: "login" };
  if (to.meta.requiresName && !user.displayName) return { name: "welcome" };
  if (to.name === "welcome" && user?.displayName) return { path: "/" };
  if (to.meta.guestOnly && user) return { path: homeFor(user) };
});

router.afterEach((to) => {
  document.title = to.meta.title || site.name;
});
