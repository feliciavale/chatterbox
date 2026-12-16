<script setup>
import { ref, computed } from "vue";
import { api } from "../api.js";
import { chat } from "../chat.js";

const dialog = ref(null);
const person = ref(null);      // { id, displayName }
const memberOf = ref(new Set()); // box ids the person is already in, as far as we know
const sentTo = ref(new Set());
const error = ref("");
const ok = ref("");
const busy = ref(null);

// Only boxes where you are owner or admin can be offered
const boxes = computed(() => chat.boxes.filter((b) => b.role === "owner" || b.role === "admin"));

defineExpose({
  open(user) {
    person.value = user;
    sentTo.value = new Set();
    error.value = "";
    ok.value = "";
    // Mark boxes we know they are already in, from member lists already loaded
    memberOf.value = new Set(
      Object.entries(chat.members)
        .filter(([, entry]) => entry.list.some((m) => m.id === user.id))
        .map(([boxId]) => Number(boxId))
    );
    dialog.value?.showModal();
  },
});

const close = () => dialog.value?.close();

async function send(box) {
  if (busy.value) return;
  busy.value = box.id;
  error.value = "";
  ok.value = "";
  try {
    await api(`/boxes/${box.id}/direct-invites`, { method: "POST", body: { userId: person.value.id } });
    sentTo.value = new Set([...sentTo.value, box.id]);
    ok.value = `Invite to ${box.name} sent. It is in this chat.`;
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <dialog ref="dialog" class="panel-dialog" aria-labelledby="invite-box-title" @click.self="close">
    <div v-if="person" class="dialog-body">
      <h2 id="invite-box-title" class="dialog-title">Invite {{ person.displayName }} to a box</h2>
      <p class="hint">The invite appears in your private chat. {{ person.displayName }} joins only after pressing Join.</p>

      <ul v-if="boxes.length" class="list">
        <li v-for="b in boxes" :key="b.id" class="list-row">
          <span class="item-name">{{ b.name }}</span>
          <span v-if="memberOf.has(b.id)" class="state">Already a member</span>
          <span v-else-if="sentTo.has(b.id)" class="state">Invite sent</span>
          <button v-else type="button" class="small" :disabled="busy !== null" @click="send(b)">
            {{ busy === b.id ? "Sending" : "Send invite" }}
          </button>
        </li>
      </ul>
      <p v-else class="hint">You can invite people only to boxes where you are the owner or an admin. Create a box first.</p>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-else-if="ok" class="form-ok" role="status">{{ ok }}</p>

      <div class="dialog-actions">
        <button type="button" class="secondary" @click="close">Done</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; max-height: 20rem; overflow-y: auto; }
.list-row { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; border: var(--rule-thin); padding: 0.5rem 0.75rem; }
.item-name { font-weight: 800; overflow-wrap: anywhere; }
.state { font-size: var(--step--1); font-weight: 700; color: var(--muted); }
</style>
