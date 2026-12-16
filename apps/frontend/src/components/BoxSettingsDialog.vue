<script setup>
import { ref, computed, watch } from "vue";
import { api } from "../api.js";
import { chat, loadBoxes, loadMembers } from "../chat.js";
import { session } from "../session.js";

const props = defineProps({ boxId: { type: Number, default: null } });
const emit = defineEmits(["left", "message-member"]);

const TABS = [
  { id: "general", label: "General" },
  { id: "channels", label: "Channels" },
  { id: "invite", label: "Invite" },
  { id: "members", label: "Members" },
  { id: "me", label: "You" },
];

const dialog = ref(null);
const tab = ref("general");
const error = ref("");
const ok = ref("");
const busy = ref(false);

// General
const name = ref("");
const description = ref("");
// Channels
const newChannel = ref("");
const renaming = ref(null);
const renameText = ref("");
// Invite
const invite = ref(null);
const canManageInvite = ref(false);
const expiresIn = ref("never");
const maxUses = ref("unlimited");
const copied = ref(false);
// Invites through private chat
const invitedIds = ref(new Set());
const memberIds = computed(() => new Set(members.value.map((m) => m.id)));
// People you have a private chat with who are not already members
const dmContacts = computed(() => chat.dms.map((d) => d.user).filter((u) => !memberIds.value.has(u.id)));
// Search for anyone by display name
const peopleQuery = ref("");
const peopleResults = ref([]);
const peopleSearched = ref(false);
let searchTimer = null;
let searchTicket = 0;
const peopleShown = computed(() => (peopleQuery.value.trim() ? peopleResults.value : dmContacts.value));

watch(peopleQuery, (q) => {
  clearTimeout(searchTimer);
  if (!q.trim()) {
    peopleResults.value = [];
    peopleSearched.value = false;
    return;
  }
  searchTimer = setTimeout(async () => {
    const ticket = ++searchTicket;
    try {
      const res = await api(`/users?q=${encodeURIComponent(q.trim())}`);
      if (ticket !== searchTicket) return;
      peopleResults.value = res.users;
      peopleSearched.value = true;
    } catch (err) {
      error.value = err.message;
    }
  }, 250);
});
// Danger zone
const confirmDelete = ref("");

const box = computed(() => chat.boxes.find((b) => b.id === props.boxId) || null);
const isOwner = computed(() => box.value?.role === "owner");
const isAdmin = computed(() => box.value?.role === "owner" || box.value?.role === "admin");
const members = computed(() => chat.members[props.boxId]?.list || []);
const myId = computed(() => session.user?.id);

function resetMessages() {
  error.value = "";
  ok.value = "";
}

function selectTab(id) {
  tab.value = id;
  resetMessages();
  if (id === "invite") {
    loadInvite();
    loadMembers(props.boxId).catch(() => {});
  }
  if (id === "members") loadMembers(props.boxId).catch((err) => (error.value = err.message));
}

defineExpose({
  open(startTab = "general") {
    if (!box.value) return;
    name.value = box.value.name;
    description.value = box.value.description;
    newChannel.value = "";
    renaming.value = null;
    confirmDelete.value = "";
    copied.value = false;
    invitedIds.value = new Set();
    peopleQuery.value = "";
    selectTab(startTab);
    dialog.value?.showModal();
  },
});

const close = () => dialog.value?.close();

async function run(action, successText) {
  if (busy.value) return;
  busy.value = true;
  resetMessages();
  try {
    await action();
    if (successText) ok.value = successText;
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}

// ---------- General ----------
const saveGeneral = () =>
  run(async () => {
    await api(`/boxes/${props.boxId}`, { method: "PATCH", body: { name: name.value, description: description.value } });
    await loadBoxes();
  }, "Saved.");

// ---------- Channels ----------
const addChannel = () =>
  run(async () => {
    await api(`/boxes/${props.boxId}/channels`, { method: "POST", body: { name: newChannel.value } });
    newChannel.value = "";
    await loadBoxes();
  }, "Channel added.");

function startRename(channel) {
  renaming.value = channel.id;
  renameText.value = channel.name;
  resetMessages();
}

const saveRename = (channel) =>
  run(async () => {
    await api(`/channels/${channel.id}`, { method: "PATCH", body: { name: renameText.value } });
    renaming.value = null;
    await loadBoxes();
  }, "Channel renamed.");

const deleteChannel = (channel) => {
  if (!window.confirm(`Delete #${channel.name} and all its messages? This can't be undone.`)) return;
  run(async () => {
    await api(`/channels/${channel.id}`, { method: "DELETE" });
    await loadBoxes();
  }, "Channel deleted.");
};

// ---------- Invite ----------
async function loadInvite() {
  invite.value = null;
  try {
    const res = await api(`/boxes/${props.boxId}/invite`);
    invite.value = res.invite;
    canManageInvite.value = res.canManage;
  } catch (err) {
    error.value = err.message;
  }
}

async function copyInvite() {
  if (!invite.value) return;
  try {
    await navigator.clipboard.writeText(invite.value.url);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2500);
  } catch {
    error.value = "Copy did not work in this browser. Select the link and copy it by hand.";
  }
}

const makeNewInvite = () =>
  run(async () => {
    const res = await api(`/boxes/${props.boxId}/invite`, {
      method: "POST",
      body: { expiresIn: expiresIn.value, maxUses: maxUses.value === "unlimited" ? null : Number(maxUses.value) },
    });
    invite.value = res.invite;
  }, "New link made. The old link no longer works.");

const inviteContact = (user) =>
  run(async () => {
    await api(`/boxes/${props.boxId}/direct-invites`, { method: "POST", body: { userId: user.id } });
    invitedIds.value = new Set([...invitedIds.value, user.id]);
  }, `Invite sent to ${user.displayName} in your private chat.`);

function describeInvite(inv) {
  const parts = [];
  parts.push(inv.expiresAt ? `Expires ${new Date(inv.expiresAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : "Never expires");
  parts.push(inv.maxUses ? `${inv.uses} of ${inv.maxUses} uses` : `Used ${inv.uses} ${inv.uses === 1 ? "time" : "times"}, no limit`);
  return parts.join(". ") + ".";
}

// ---------- Members ----------
const roleLabel = { owner: "Owner", admin: "Admin", member: "Member" };

const setRole = (member, role) => {
  if (role === "owner" && !window.confirm(`Make ${member.displayName} the owner? You will become an admin.`)) return;
  run(async () => {
    await api(`/boxes/${props.boxId}/members/${member.id}`, { method: "PATCH", body: { role } });
    await Promise.all([loadMembers(props.boxId), loadBoxes()]);
  }, role === "owner" ? `${member.displayName} is now the owner.` : "Role updated.");
};

function canRemove(member) {
  if (member.id === myId.value || member.role === "owner") return false;
  if (member.role === "admin") return isOwner.value;
  return isAdmin.value;
}

const removeMember = (member) => {
  if (!window.confirm(`Remove ${member.displayName} from ${box.value.name}?`)) return;
  run(async () => {
    await api(`/boxes/${props.boxId}/members/${member.id}`, { method: "DELETE" });
    await loadMembers(props.boxId);
  }, `${member.displayName} was removed.`);
};

function messageMember(member) {
  close();
  emit("message-member", member);
}

// ---------- You ----------
const toggleMute = () =>
  run(async () => {
    await api(`/boxes/${props.boxId}/me`, { method: "PATCH", body: { muted: !box.value.muted } });
    await loadBoxes();
  }, box.value?.muted ? "Unread counts are shown again." : "Muted. Unread counts are hidden for this box.");

const leaveBox = () => {
  if (!window.confirm(`Leave ${box.value.name}? You will need a new invite link to come back.`)) return;
  run(async () => {
    await api(`/boxes/${props.boxId}/leave`, { method: "POST" });
    close();
    emit("left", props.boxId);
  });
};

const deleteBox = () =>
  run(async () => {
    await api(`/boxes/${props.boxId}`, { method: "DELETE" });
    close();
  });
</script>

<template>
  <dialog ref="dialog" class="panel-dialog wide" aria-labelledby="box-settings-title" @click.self="close">
    <div v-if="box" class="dialog-body">
      <h2 id="box-settings-title" class="dialog-title">{{ box.name }} settings</h2>

      <div class="tabs" role="tablist">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          role="tab"
          class="tab"
          :class="{ active: tab === t.id }"
          :aria-selected="tab === t.id"
          @click="selectTab(t.id)"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- General -->
      <form v-if="tab === 'general'" class="pane" @submit.prevent="saveGeneral">
        <div class="field">
          <label for="bs-name">Name</label>
          <input id="bs-name" v-model="name" maxlength="40" :disabled="!isAdmin" required />
        </div>
        <div class="field">
          <label for="bs-desc">Description</label>
          <input id="bs-desc" v-model="description" maxlength="200" :disabled="!isAdmin" />
        </div>
        <p v-if="!isAdmin" class="hint">Only the owner and admins can change these.</p>
        <div v-else class="dialog-actions">
          <button type="submit" :disabled="busy || name.trim().length < 2">Save</button>
        </div>
      </form>

      <!-- Channels -->
      <div v-else-if="tab === 'channels'" class="pane">
        <ul class="list">
          <li v-for="c in box.channels" :key="c.id" class="list-row">
            <template v-if="renaming === c.id">
              <form class="row grow" @submit.prevent="saveRename(c)">
                <label :for="`rename-${c.id}`" class="visually-hidden">New name for #{{ c.name }}</label>
                <input :id="`rename-${c.id}`" v-model="renameText" maxlength="30" class="grow" required />
                <button type="submit" class="small" :disabled="busy">Save</button>
                <button type="button" class="small secondary" @click="renaming = null">Cancel</button>
              </form>
            </template>
            <template v-else>
              <span class="item-name">#{{ c.name }}</span>
              <span v-if="isAdmin" class="row">
                <button type="button" class="small secondary" @click="startRename(c)">Rename</button>
                <button type="button" class="small danger" :disabled="box.channels.length <= 1" @click="deleteChannel(c)">Delete</button>
              </span>
            </template>
          </li>
        </ul>
        <form v-if="isAdmin" class="field" @submit.prevent="addChannel">
          <label for="bs-new-channel">Add a channel</label>
          <div class="row">
            <input id="bs-new-channel" v-model="newChannel" maxlength="30" class="grow" placeholder="for example: releases" />
            <button type="submit" :disabled="busy || !newChannel.trim()">Add</button>
          </div>
          <p class="hint">Lowercase letters, numbers and dashes. Spaces become dashes.</p>
        </form>
        <p v-else class="hint">Only the owner and admins can add, rename or delete channels.</p>
      </div>

      <!-- Invite -->
      <div v-else-if="tab === 'invite'" class="pane">
        <template v-if="invite">
          <div class="field">
            <label for="bs-invite">Invite link</label>
            <div class="row">
              <input id="bs-invite" :value="invite.url" readonly class="grow" @focus="$event.target.select()" />
              <button type="button" @click="copyInvite">{{ copied ? "Copied" : "Copy link" }}</button>
            </div>
            <p class="hint">{{ describeInvite(invite) }} Anyone with this link can join.</p>
          </div>
        </template>
        <p v-else-if="!canManageInvite" class="hint">There is no active invite link. Ask the owner or an admin for a new one.</p>

        <div v-if="canManageInvite" class="new-link">
          <p class="label">Invite people directly</p>
          <div class="field">
            <label for="bs-invite-search" class="visually-hidden">Find people by display name</label>
            <input
              id="bs-invite-search"
              v-model="peopleQuery"
              enterkeyhint="search"
              maxlength="30"
              autocomplete="off"
              placeholder="Find people by display name"
            />
          </div>
          <p v-if="!peopleQuery.trim() && dmContacts.length" class="hint">From your private chats</p>
          <ul v-if="peopleShown.length" class="list">
            <li v-for="u in peopleShown" :key="u.id" class="list-row">
              <span class="item-name">{{ u.displayName }}</span>
              <span v-if="memberIds.has(u.id)" class="role">Already in this box</span>
              <span v-else-if="invitedIds.has(u.id)" class="role">Invite sent</span>
              <button v-else type="button" class="small" :disabled="busy" @click="inviteContact(u)">Send invite</button>
            </li>
          </ul>
          <p v-else-if="peopleQuery.trim() && peopleSearched" class="hint">No one with a display name starting with "{{ peopleQuery.trim() }}".</p>
          <p v-else-if="!peopleQuery.trim()" class="hint">People you have a private chat with, and who are not in this box yet, appear here. Search to find anyone else.</p>
          <p class="hint">They get an invite card in a private chat with you and join only after pressing Join.</p>
        </div>

        <form v-if="canManageInvite" class="new-link" @submit.prevent="makeNewInvite">
          <p class="label">Make a new link</p>
          <div class="row">
            <div class="field">
              <label for="bs-expiry">Expires</label>
              <select id="bs-expiry" v-model="expiresIn">
                <option value="never">Never</option>
                <option value="1d">After 1 day</option>
                <option value="7d">After 7 days</option>
              </select>
            </div>
            <div class="field">
              <label for="bs-uses">Number of uses</label>
              <select id="bs-uses" v-model="maxUses">
                <option value="unlimited">No limit</option>
                <option value="1">1</option>
                <option value="10">10</option>
                <option value="50">50</option>
              </select>
            </div>
          </div>
          <p class="hint">Making a new link stops the current one from working.</p>
          <div class="dialog-actions">
            <button type="submit" :disabled="busy">Make new link</button>
          </div>
        </form>
      </div>

      <!-- Members -->
      <div v-else-if="tab === 'members'" class="pane">
        <ul class="list">
          <li v-for="m in members" :key="m.id" class="list-row member">
            <span class="item-name">
              <span class="status" :class="{ online: m.online }" :title="m.online ? 'Online' : 'Offline'"></span>
              {{ m.displayName }}<span v-if="m.id === myId" class="you"> (you)</span>
              <span class="role">{{ roleLabel[m.role] }}</span>
            </span>
            <span class="row">
              <button v-if="m.id !== myId" type="button" class="small secondary" @click="messageMember(m)">Message</button>
              <template v-if="isOwner && m.id !== myId">
                <button v-if="m.role === 'member'" type="button" class="small secondary" @click="setRole(m, 'admin')">Make admin</button>
                <button v-if="m.role === 'admin'" type="button" class="small secondary" @click="setRole(m, 'member')">Remove admin</button>
                <button type="button" class="small secondary" @click="setRole(m, 'owner')">Make owner</button>
              </template>
              <button v-if="canRemove(m)" type="button" class="small danger" @click="removeMember(m)">Remove</button>
            </span>
          </li>
        </ul>
        <p class="hint">Owner: everything, including roles and deleting the box. Admins: details, channels, invite links and removing members.</p>
      </div>

      <!-- You -->
      <div v-else-if="tab === 'me'" class="pane">
        <div class="setting">
          <div>
            <p class="label">Mute this box</p>
            <p class="hint">Hides unread counts for {{ box.name }}. Messages still arrive.</p>
          </div>
          <button type="button" class="secondary" :aria-pressed="box.muted" @click="toggleMute">
            {{ box.muted ? "Unmute" : "Mute" }}
          </button>
        </div>

        <div v-if="!isOwner" class="setting">
          <div>
            <p class="label">Leave this box</p>
            <p class="hint">You will need a new invite link to come back.</p>
          </div>
          <button type="button" class="danger" @click="leaveBox">Leave box</button>
        </div>

        <form v-else class="setting danger-zone" @submit.prevent="deleteBox">
          <div class="field grow">
            <p class="label">Delete this box</p>
            <p class="hint">Deletes every channel and message for everyone. This can't be undone. As the owner you can't leave; make someone else the owner under Members first if you want to.</p>
            <label for="bs-confirm">Type the box name to confirm</label>
            <input id="bs-confirm" v-model="confirmDelete" autocomplete="off" />
          </div>
          <button type="submit" class="danger" :disabled="busy || confirmDelete !== box.name">Delete box</button>
        </form>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-else-if="ok" class="form-ok" role="status">{{ ok }}</p>

      <div class="dialog-actions">
        <button type="button" class="secondary" @click="close">Done</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.wide { width: min(44rem, calc(100vw - 2rem)); }
.tabs { display: flex; flex-wrap: wrap; gap: 0.5rem; border-bottom: var(--rule); padding-bottom: 0.75rem; }
.tab {
  background: var(--bg);
  color: var(--text);
  box-shadow: none;
  border: var(--rule-thin);
  padding: 0.375rem 0.75rem;
  font-size: var(--step--1);
}
.tab:active:not(:disabled) { transform: none; }
.tab.active, .tab.active:hover:not(:disabled) { background: var(--accent); color: var(--on-accent); border: var(--rule); }

.pane { display: grid; gap: 1rem; min-height: 10rem; align-content: start; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; max-height: 22rem; overflow-y: auto; }
.list-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  border: var(--rule-thin);
  padding: 0.5rem 0.75rem;
}
.item-name { font-weight: 800; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
.role { font-size: var(--step--1); font-weight: 700; color: var(--muted); }
.you { font-weight: 400; font-size: var(--step--1); }
.status { width: 0.625rem; height: 0.625rem; border: 2px solid var(--line); background: transparent; display: inline-block; }
.status.online { background: var(--accent); }
.grow { flex: 1; min-width: 10rem; }
.label { font-weight: 800; }
.new-link { display: grid; gap: 0.75rem; border-top: var(--rule); padding-top: 1rem; }
.setting { display: flex; justify-content: space-between; align-items: center; gap: 1rem; border: var(--rule-thin); padding: 0.75rem; flex-wrap: wrap; }
.danger-zone { align-items: flex-end; }
</style>
