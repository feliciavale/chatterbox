<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api.js";
import { loadBoxes } from "../chat.js";

const router = useRouter();
const dialog = ref(null);
const name = ref("");
const description = ref("");
const inviteText = ref("");
const error = ref("");
const joinError = ref("");
const busy = ref(false);

defineExpose({
  open() {
    name.value = "";
    description.value = "";
    inviteText.value = "";
    error.value = "";
    joinError.value = "";
    dialog.value?.showModal();
  },
});

const close = () => dialog.value?.close();

async function create() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const res = await api("/boxes", { method: "POST", body: { name: name.value, description: description.value } });
    await loadBoxes();
    close();
    router.push(`/b/${res.boxId}/${res.channelId}`);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}

// Accept a full invite link or just the code
function join() {
  const text = inviteText.value.trim();
  const match = text.match(/\/invite\/([A-Za-z0-9_-]{6,32})/) || text.match(/^([A-Za-z0-9_-]{6,32})$/);
  if (!match) {
    joinError.value = "That does not look like an invite link. Paste the whole link someone sent you; it contains /invite/ followed by a code.";
    return;
  }
  close();
  router.push(`/invite/${match[1]}`);
}
</script>

<template>
  <dialog ref="dialog" class="panel-dialog" aria-labelledby="create-title" @click.self="close">
    <div class="dialog-body">
      <h2 id="create-title" class="dialog-title">New box</h2>

      <form class="section" @submit.prevent="create">
        <div class="field">
          <label for="box-name">Name</label>
          <input id="box-name" v-model="name" maxlength="40" required autocomplete="off" />
        </div>
        <div class="field">
          <label for="box-desc">Description <span class="optional">(optional)</span></label>
          <input id="box-desc" v-model="description" maxlength="200" autocomplete="off" />
        </div>
        <p class="hint">You become the owner. The box starts with a #general channel.</p>
        <div class="dialog-actions">
          <button type="submit" :disabled="busy || name.trim().length < 2">{{ busy ? "Creating" : "Create box" }}</button>
        </div>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </form>

      <form class="section join" @submit.prevent="join">
        <div class="field">
          <label for="invite-link">Join with an invite link</label>
          <div class="row">
            <input id="invite-link" v-model="inviteText" class="grow" placeholder="Paste the link here" autocomplete="off" />
            <button type="submit" class="secondary" :disabled="!inviteText.trim()">Open link</button>
          </div>
        </div>
        <p v-if="joinError" class="form-error" role="alert">{{ joinError }}</p>
      </form>

      <div class="dialog-actions">
        <button type="button" class="secondary small" @click="close">Cancel</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.section { display: grid; gap: 0.875rem; }
.join { border-top: var(--rule); padding-top: 1rem; }
.optional { font-weight: 400; color: var(--muted); }
.grow { flex: 1; min-width: 12rem; }
</style>
