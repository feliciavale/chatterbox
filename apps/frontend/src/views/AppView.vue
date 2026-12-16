<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api.js";
import { session, signOut } from "../session.js";
import {
  chat, connect, disconnect, reconnect, loadBoxes, loadDms, loadMembers,
  openView, closeView, sendMessage, showNotice,
} from "../chat.js";
import BrandLockup from "../components/BrandLockup.vue";
import BoxSettingsDialog from "../components/BoxSettingsDialog.vue";
import AppSettingsDialog from "../components/AppSettingsDialog.vue";
import CreateBoxDialog from "../components/CreateBoxDialog.vue";
import NewDmDialog from "../components/NewDmDialog.vue";
import InviteCard from "../components/InviteCard.vue";
import InviteToBoxDialog from "../components/InviteToBoxDialog.vue";
import logo from "../assets/logo.png";

const MAX_LENGTH = 1000;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

const route = useRoute();
const router = useRouter();

const draft = ref("");
const logEl = ref(null);
const sidebarOpen = ref(false);
const dmsLoaded = ref(false);
const boxSettings = ref(null);
const appSettings = ref(null);
const createDialog = ref(null);
const newDm = ref(null);
const inviteToBox = ref(null);

const me = computed(() => session.user);
const mode = computed(() => (route.name === "dm" ? "dm" : "box"));
const currentBox = computed(() =>
  route.name === "box" ? chat.boxes.find((b) => b.id === Number(route.params.boxId)) || null : null
);
const currentChannel = computed(() =>
  currentBox.value?.channels.find((c) => c.id === Number(route.params.channelId)) || null
);
const currentDm = computed(() =>
  route.name === "dm" ? chat.dms.find((d) => d.id === Number(route.params.dmId)) || null : null
);
const members = computed(() => (currentBox.value ? chat.members[currentBox.value.id]?.list || [] : []));
const onlineCount = computed(() => members.value.filter((m) => m.online).length);
const isAdmin = computed(() => ["owner", "admin"].includes(currentBox.value?.role));
const remaining = computed(() => MAX_LENGTH - draft.value.length);

const boxUnread = (box) => (box.muted ? 0 : box.channels.reduce((n, c) => n + c.unread, 0));
const dmUnread = computed(() => chat.dms.reduce((n, d) => n + d.unread, 0));
const badge = (n) => (n > 99 ? "99+" : String(n));

function initials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2);
  return letters.toUpperCase();
}

// ---------- Which conversation the address points at ----------
const structureKey = computed(() =>
  chat.boxes.map((b) => `${b.id}:${b.channels.map((c) => c.id).join(",")}`).join("|") +
  "#" + chat.dms.map((d) => d.id).join(",")
);

function syncRoute() {
  if (!chat.boxesLoaded) return;
  sidebarOpen.value = false;

  if (route.name === "home") {
    const first = chat.boxes[0];
    if (first) router.replace(`/b/${first.id}/${first.channels[0].id}`);
    else closeView();
    return;
  }
  if (route.name === "box") {
    const box = currentBox.value;
    if (!box) {
      showNotice("That box was not found, or you are no longer a member.");
      router.replace("/");
      return;
    }
    if (!currentChannel.value) {
      router.replace(`/b/${box.id}/${box.channels[0].id}`);
      return;
    }
    openView("channel", currentChannel.value.id);
    if (!chat.members[box.id]) loadMembers(box.id).catch(() => {});
    return;
  }
  if (route.name === "dm") {
    if (!route.params.dmId) {
      closeView();
      return;
    }
    if (!currentDm.value) {
      if (dmsLoaded.value) {
        showNotice("That private chat was not found.");
        router.replace("/dm");
      }
      return;
    }
    openView("dm", currentDm.value.id);
  }
}

watch(() => [route.fullPath, chat.boxesLoaded, dmsLoaded.value, structureKey.value], syncRoute);

// ---------- Messages ----------
const sameAuthor = (a, b) => (a.userId != null || b.userId != null ? a.userId === b.userId : a.username === b.username);

const items = computed(() => {
  const out = [];
  let prev = null;
  for (const m of chat.messages) {
    const date = new Date(m.createdAt);
    const newDay = !prev || date.toDateString() !== new Date(prev.createdAt).toDateString();
    if (newDay) out.push({ type: "day", key: `day-${m.id}`, label: dayLabel(date) });
    const grouped = !newDay && sameAuthor(prev, m) && date - new Date(prev.createdAt) < GROUP_WINDOW_MS;
    out.push({ type: "msg", key: m.id, m, grouped, mine: m.userId != null && m.userId === me.value?.id });
    prev = m;
  }
  return out;
});

function dayLabel(date) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function scrollToEnd() {
  nextTick(() => {
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
  });
}

function send() {
  const body = draft.value.trim();
  if (!body) return;
  if (sendMessage(body)) draft.value = "";
}

function onComposerKey(e) {
  // Enter sends, Shift+Enter adds a new line
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
}

const placeholder = computed(() =>
  chat.view?.type === "dm" ? `Message ${currentDm.value?.user.displayName || ""}` : `Message #${currentChannel.value?.name || ""}`
);

// ---------- Actions ----------
async function messageMember(member) {
  try {
    const res = await api("/dms", { method: "POST", body: { userId: member.id } });
    await loadDms();
    router.push(`/dm/${res.dm.id}`);
  } catch (err) {
    showNotice(err.message);
  }
}

function onLeft(boxId) {
  const box = chat.boxes.find((b) => b.id === boxId);
  showNotice(`You left ${box ? box.name : "the box"}.`);
  loadBoxes().catch(() => {});
  router.replace("/");
}

function onNameChanged() {
  reconnect();
  if (currentBox.value) loadMembers(currentBox.value.id).catch(() => {});
}

async function handleSignOut() {
  disconnect();
  await signOut();
  router.replace("/login");
}

// ---------- Start ----------
onMounted(async () => {
  try {
    await Promise.all([loadBoxes(), loadDms()]);
  } catch (err) {
    showNotice(err.message);
  }
  dmsLoaded.value = true;
  syncRoute();

  connect({
    onSessionLost(reason) {
      disconnect();
      if (reason === "unauthorized") {
        session.user = null;
        router.replace("/login");
      } else {
        router.replace("/welcome");
      }
    },
    onBoxRemoved(boxId, name, reason) {
      const label = name || "A box";
      showNotice(reason === "deleted" ? `${label} was deleted.` : `You were removed from ${label}.`);
      if (currentBox.value?.id === boxId || route.name === "box") router.replace("/");
    },
    onChannelRemoved(channelId, boxId) {
      if (chat.view?.type === "channel" && chat.view.id === channelId) {
        showNotice("That channel was deleted.");
        router.replace(`/b/${boxId}`);
      }
    },
    onOpenFailed(error) {
      showNotice(error);
      router.replace("/");
    },
    onMessages: scrollToEnd,
  });
});

onBeforeUnmount(() => disconnect());
</script>

<template>
  <div class="app" :class="{ 'sidebar-open': sidebarOpen }">
    <!-- Box bar -->
    <nav class="boxbar" aria-label="Boxes and private chats">
      <RouterLink to="/dm" class="tile" :class="{ active: mode === 'dm' }" title="Private chats" aria-label="Private chats">
        <span class="tile-text">DM</span>
        <span v-if="dmUnread" class="badge tile-badge">{{ badge(dmUnread) }}</span>
      </RouterLink>
      <div class="bar-rule" aria-hidden="true"></div>
      <ul class="tiles">
        <li v-for="b in chat.boxes" :key="b.id">
          <RouterLink
            :to="`/b/${b.id}`"
            class="tile"
            :class="{ active: currentBox?.id === b.id }"
            :title="b.name"
            :aria-label="b.name + (boxUnread(b) ? `, ${boxUnread(b)} unread` : '')"
          >
            <span class="tile-text">{{ initials(b.name) }}</span>
            <span v-if="boxUnread(b)" class="badge tile-badge">{{ badge(boxUnread(b)) }}</span>
          </RouterLink>
        </li>
      </ul>
      <button type="button" class="tile add" title="New box, or join with a link" aria-label="New box, or join with a link" @click="createDialog.open()">+</button>
      <button type="button" class="tile gear" title="Settings" aria-label="Settings" @click="appSettings.open()">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square"
            d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
          <rect x="7.5" y="7.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.5" />
        </svg>
      </button>
    </nav>

    <!-- Sidebar -->
    <aside class="sidebar" aria-label="Conversations">
      <div class="brand"><BrandLockup size="large" /></div>

      <template v-if="mode === 'box' && currentBox">
        <div class="side-head">
          <h2>{{ currentBox.name }}</h2>
          <button type="button" class="small secondary" @click="boxSettings.open()">Box settings</button>
        </div>
        <p v-if="currentBox.muted" class="muted-tag">Muted</p>

        <h3 class="side-label">Channels</h3>
        <ul class="nav-list">
          <li v-for="c in currentBox.channels" :key="c.id">
            <RouterLink :to="`/b/${currentBox.id}/${c.id}`" class="nav-item" :class="{ active: currentChannel?.id === c.id, unread: c.unread && !currentBox.muted }">
              <span class="nav-name">#{{ c.name }}</span>
              <span v-if="c.unread && !currentBox.muted" class="badge">{{ badge(c.unread) }}</span>
            </RouterLink>
          </li>
        </ul>
        <div class="side-actions">
          <button v-if="isAdmin" type="button" class="text-button" @click="boxSettings.open('channels')">Add a channel</button>
          <button type="button" class="text-button" @click="boxSettings.open('invite')">Invite people</button>
        </div>

        <h3 class="side-label">Members ({{ onlineCount }} of {{ members.length }} online)</h3>
        <ul class="people">
          <li v-for="m in members" :key="m.id">
            <span class="status" :class="{ online: m.online }" :title="m.online ? 'Online' : 'Offline'"></span>
            <span class="person">{{ m.displayName }}<span v-if="m.id === me?.id" class="you"> (you)</span></span>
            <button v-if="m.id !== me?.id" type="button" class="text-button msg-link" :aria-label="`Message ${m.displayName}`" @click="messageMember(m)">Message</button>
          </li>
        </ul>
      </template>

      <template v-else-if="mode === 'dm'">
        <div class="side-head">
          <h2>Private chats</h2>
          <button type="button" class="small" @click="newDm.open()">New</button>
        </div>
        <ul class="nav-list">
          <li v-for="d in chat.dms" :key="d.id">
            <RouterLink :to="`/dm/${d.id}`" class="nav-item" :class="{ active: currentDm?.id === d.id, unread: d.unread }">
              <span class="nav-name">{{ d.user.displayName }}</span>
              <span v-if="d.unread" class="badge">{{ badge(d.unread) }}</span>
            </RouterLink>
          </li>
        </ul>
        <p v-if="dmsLoaded && !chat.dms.length" class="side-hint">No private chats yet. Press New to message someone.</p>
      </template>

      <template v-else-if="chat.boxesLoaded && !chat.boxes.length">
        <p class="side-hint">You are not in any boxes yet.</p>
      </template>

      <footer class="side-foot">
        <p v-if="chat.instance" class="server">Server: {{ chat.instance }}</p>
        <p class="foot-links">
          <button type="button" class="text-button plain" @click="appSettings.open()">Settings</button>
          <RouterLink to="/privacy">Privacy</RouterLink>
          <RouterLink to="/terms">Terms</RouterLink>
        </p>
      </footer>
    </aside>

    <!-- Chat -->
    <main class="chat">
      <header class="topbar">
        <button type="button" class="small secondary menu-toggle" :aria-expanded="sidebarOpen" @click="sidebarOpen = !sidebarOpen">
          {{ sidebarOpen ? "Close" : "Menu" }}
        </button>
        <div class="title">
          <template v-if="chat.view?.type === 'channel' && currentChannel">
            <h1>#{{ currentChannel.name }}</h1>
            <p>{{ currentBox.name }}<template v-if="currentBox.description">: {{ currentBox.description }}</template></p>
          </template>
          <template v-else-if="chat.view?.type === 'dm' && currentDm">
            <h1>{{ currentDm.user.displayName }}</h1>
            <p>Private chat. Only the two of you can read it.</p>
          </template>
          <template v-else>
            <h1>{{ mode === "dm" ? "Private chats" : "Chatter Box" }}</h1>
          </template>
        </div>
        <button
          v-if="chat.view?.type === 'dm' && currentDm"
          type="button"
          class="small secondary invite-btn"
          @click="inviteToBox.open(currentDm.user)"
        >
          Invite to a box
        </button>
      </header>

      <p v-if="chat.everConnected && !chat.connected" class="banner" role="status">Connection lost. Reconnecting automatically.</p>
      <p v-else-if="!chat.everConnected" class="banner" role="status">Connecting to the chat server.</p>

      <template v-if="chat.view">
        <div ref="logEl" class="log" role="log" aria-live="polite" aria-label="Messages">
          <div v-if="chat.historyLoaded && !chat.messages.length" class="empty">
            <img :src="logo" alt="" />
            <p>No messages yet. Write the first one below.</p>
          </div>

          <template v-for="item in items" :key="item.key">
            <div v-if="item.type === 'day'" class="day" role="separator"><span>{{ item.label }}</span></div>
            <article v-else class="msg" :class="{ mine: item.mine, grouped: item.grouped }">
              <header v-if="!item.grouped" class="msg-head">
                <strong>{{ item.m.username }}</strong>
                <time :datetime="item.m.createdAt">{{ time(item.m.createdAt) }}</time>
              </header>
              <InviteCard v-if="item.m.kind === 'invite'" :message="item.m" />
              <p v-else class="msg-body">{{ item.m.body }}</p>
            </article>
          </template>
        </div>

        <form class="composer" @submit.prevent="send">
          <label for="draft" class="visually-hidden">{{ placeholder }}</label>
          <textarea id="draft" v-model="draft" rows="2" :maxlength="MAX_LENGTH" :placeholder="placeholder" @keydown="onComposerKey"></textarea>
          <div class="composer-side">
            <button type="submit" :disabled="!draft.trim() || !chat.connected">Send</button>
            <span v-if="remaining < 100" class="count">{{ remaining }} left</span>
          </div>
        </form>
      </template>

      <section v-else-if="mode === 'dm'" class="placeholder">
        <img :src="logo" alt="" />
        <h2>Pick a chat, or start a new one</h2>
        <p>Private chats are between two people. Find anyone by their display name.</p>
        <button type="button" @click="newDm.open()">New private chat</button>
      </section>

      <section v-else-if="chat.boxesLoaded && !chat.boxes.length" class="placeholder">
        <img :src="logo" alt="" />
        <h2>No boxes yet</h2>
        <p>Create a box for your group, or paste an invite link someone sent you.</p>
        <button type="button" @click="createDialog.open()">New box or join</button>
      </section>

      <p v-if="chat.notice" class="notice" role="alert">{{ chat.notice }}</p>
    </main>

    <BoxSettingsDialog ref="boxSettings" :box-id="currentBox?.id ?? null" @left="onLeft" @message-member="messageMember" />
    <AppSettingsDialog ref="appSettings" @name-changed="onNameChanged" @sign-out="handleSignOut" />
    <CreateBoxDialog ref="createDialog" />
    <NewDmDialog ref="newDm" />
    <InviteToBoxDialog ref="inviteToBox" />
  </div>
</template>

<style scoped>
.app {
  height: 100%;
  display: grid;
  grid-template-columns: 4.75rem 17rem 1fr;
}

/* ---------- Box bar ---------- */
.boxbar {
  border-right: var(--rule);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 0;
  overflow-y: auto;
}
.tiles { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.75rem; }
.tile {
  position: relative;
  width: 3rem;
  height: 3rem;
  display: grid;
  place-items: center;
  border: var(--rule);
  background: var(--bg);
  color: var(--text);
  text-decoration: none;
  font-weight: 900;
  font-stretch: 112%;
  font-size: var(--step-0);
  box-shadow: none;
  padding: 0;
}
.tile:hover, button.tile:hover:not(:disabled) { background: var(--highlight); color: var(--on-highlight); }
button.tile:active:not(:disabled) { transform: none; }
.tile.active, .tile.active:hover { background: var(--accent); color: var(--on-accent); box-shadow: var(--shadow-small); }
.tile.add { font-size: var(--step-2); line-height: 1; }
.tile.gear { margin-top: auto; }
.tile-badge { position: absolute; top: -0.5rem; right: -0.6rem; }
.bar-rule { width: 2rem; height: 3px; background: var(--line); }

/* ---------- Sidebar ---------- */
.sidebar {
  border-right: var(--rule);
  display: flex;
  flex-direction: column;
  padding: 1.25rem 0.75rem;
  overflow-y: auto;
  min-height: 0;
}
.brand { display: flex; padding: 0 0.75rem 1.25rem; }
.side-head { display: grid; gap: 0.5rem; padding: 0 0.75rem; justify-items: start; }
.side-head h2 {
  font-size: var(--step-2);
  font-weight: 900;
  font-stretch: 112%;
  line-height: 1.1;
  color: var(--heading);
  overflow-wrap: anywhere;
}
.muted-tag {
  margin: 0.5rem 0.75rem 0;
  justify-self: start;
  display: inline-block;
  font-size: var(--step--1);
  font-weight: 800;
  border: var(--rule-thin);
  padding: 0 0.375rem;
  width: fit-content;
}
.side-label { font-size: var(--step--1); font-weight: 800; margin: 1.5rem 0.75rem 0.5rem; }
.nav-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.375rem; }
.nav-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.75rem;
  border: 3px solid transparent;
  color: var(--text);
  text-decoration: none;
  font-weight: 600;
}
.nav-item:hover { background: var(--highlight); color: var(--on-highlight); border-color: var(--line); }
.nav-item.unread .nav-name { font-weight: 900; }
.nav-item.active, .nav-item.active:hover { background: var(--accent); color: var(--on-accent); border-color: var(--line); box-shadow: var(--shadow-small); }
.nav-name { font-size: var(--step-1); font-weight: 800; font-stretch: 112%; overflow-wrap: anywhere; }
.side-actions { display: grid; gap: 0.375rem; justify-items: start; padding: 0.75rem 0.75rem 0; font-size: var(--step--1); }
.people { list-style: none; margin: 0; padding: 0 0.75rem; display: grid; gap: 0.375rem; }
.people li { display: flex; align-items: center; gap: 0.5rem; }
.person { font-weight: 600; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.you { font-weight: 400; font-size: var(--step--1); }
.status { flex: none; width: 0.625rem; height: 0.625rem; border: 2px solid var(--line); }
.status.online { background: var(--accent); }
.msg-link { font-size: var(--step--1); }
.side-hint { padding: 1rem 0.75rem; color: var(--muted); font-weight: 700; }

.side-foot { margin-top: auto; padding: 1.5rem 0.75rem 0; font-size: var(--step--1); display: grid; gap: 0.375rem; }
.server { color: var(--muted); font-weight: 600; word-break: break-all; }
.foot-links { display: flex; gap: 1rem; flex-wrap: wrap; }
.foot-links a, .text-button.plain { color: var(--text); font-weight: 700; font-size: inherit; }

/* ---------- Chat ---------- */
.chat { display: flex; flex-direction: column; min-height: 0; min-width: 0; position: relative; }
.topbar {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1rem 1.5rem;
  border-bottom: var(--rule);
}
.menu-toggle { display: none; }
.title { min-width: 0; flex: 1; }
.invite-btn { flex: none; }
.title h1 {
  font-size: var(--step-4);
  font-weight: 900;
  font-stretch: 125%;
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--heading);
  padding-bottom: 0.1em;
  overflow-wrap: anywhere;
}
.title p { color: var(--muted); font-weight: 700; margin-top: 0.25rem; }

.banner { background: var(--highlight); color: var(--on-highlight); border-bottom: var(--rule); padding: 0.5rem 1.5rem; font-weight: 700; }

.log { flex: 1; overflow-y: auto; min-height: 0; padding: 1rem 1.5rem 1.5rem; }
.empty { display: grid; justify-items: center; gap: 1rem; padding: 3rem 1rem; text-align: center; font-weight: 700; }
.empty img { width: 5rem; height: auto; }

.day { display: flex; align-items: center; gap: 0.75rem; margin: 1.5rem 0 0.75rem; font-size: var(--step--1); font-weight: 800; }
.day span { border: var(--rule-thin); padding: 0.125rem 0.5rem; }
.day::after { content: ""; flex: 1; height: 3px; background: var(--line); }

.msg { max-width: 68ch; padding: 0.5rem 0.875rem 0.375rem; border-left: 6px solid transparent; margin-top: 0.5rem; }
.msg.grouped { margin-top: 0; padding-top: 0.125rem; }
.msg.mine { background: var(--mine); color: var(--on-mine); border-left-color: var(--accent); }
.msg-head { display: flex; align-items: baseline; gap: 0.625rem; }
.msg-head strong { font-weight: 800; font-stretch: 112%; }
.msg.mine .msg-head strong { color: var(--mine-name); }
.msg-head time { font-size: var(--step--1); color: var(--muted); font-weight: 600; }
.msg.mine .msg-head time { color: var(--on-mine); }
.msg-body { white-space: pre-wrap; overflow-wrap: anywhere; }

.composer { display: flex; gap: 0.75rem; align-items: flex-start; padding: 1rem 1.5rem 1.25rem; border-top: var(--rule); }
.composer textarea { flex: 1; resize: none; line-height: 1.4; min-width: 0; }
.composer-side { display: grid; gap: 0.375rem; justify-items: end; }
.count { font-size: var(--step--1); color: var(--muted); font-weight: 700; }

.placeholder { flex: 1; display: grid; align-content: center; justify-items: start; gap: 1rem; padding: 2rem clamp(1.5rem, 5vw, 4rem); max-width: 40rem; }
.placeholder img { width: 5rem; height: auto; }
.placeholder h2 { font-size: var(--step-3); font-weight: 900; font-stretch: 125%; line-height: 1.05; color: var(--heading); padding-bottom: 0.1em; }

.notice {
  position: absolute;
  left: 1.5rem;
  right: 1.5rem;
  bottom: 6rem;
  background: var(--primary);
  color: var(--on-primary);
  border: var(--rule);
  box-shadow: var(--shadow-small);
  padding: 0.625rem 0.875rem;
  font-weight: 700;
  z-index: 5;
}

/* ---------- Small screens ---------- */
@media (max-width: 760px) {
  .app { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .boxbar { flex-direction: row; border-right: 0; border-bottom: var(--rule); padding: 0.75rem; overflow-x: auto; overflow-y: visible; }
  .tiles { grid-auto-flow: column; }
  .bar-rule { width: 3px; height: 2rem; }
  .tile.gear { margin-top: 0; margin-left: auto; }
  .sidebar {
    display: none;
    position: fixed;
    inset: auto 0 0 0;
    top: calc(4.5rem + 3px); /* just below the box bar */
    z-index: 10;
    background: var(--bg);
    border-right: 0;
  }
  .sidebar-open .sidebar { display: flex; }
  .menu-toggle { display: inline-block; }
  .topbar { padding: 0.75rem 1rem; }
  .title h1 { font-size: var(--step-2); }
  .log, .composer { padding-left: 1rem; padding-right: 1rem; }
}
</style>
