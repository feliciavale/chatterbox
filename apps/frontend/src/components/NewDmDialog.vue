<script setup>
import { ref, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api.js";
import { loadDms } from "../chat.js";

const router = useRouter();
const dialog = ref(null);
const query = ref("");
const results = ref([]);
const searched = ref(false);
const error = ref("");
let timer = null;
let latest = 0;

defineExpose({
  open() {
    query.value = "";
    results.value = [];
    searched.value = false;
    error.value = "";
    dialog.value?.showModal();
  },
});

const close = () => dialog.value?.close();

// Search as the person types, a moment after they stop
watch(query, (q) => {
  clearTimeout(timer);
  error.value = "";
  if (!q.trim()) {
    results.value = [];
    searched.value = false;
    return;
  }
  timer = setTimeout(async () => {
    const ticket = ++latest;
    try {
      const res = await api(`/users?q=${encodeURIComponent(q.trim())}`);
      if (ticket !== latest) return;
      results.value = res.users;
      searched.value = true;
    } catch (err) {
      error.value = err.message;
    }
  }, 250);
});

async function start(user) {
  error.value = "";
  try {
    const res = await api("/dms", { method: "POST", body: { userId: user.id } });
    await loadDms();
    close();
    router.push(`/dm/${res.dm.id}`);
  } catch (err) {
    error.value = err.message;
  }
}
</script>

<template>
  <dialog ref="dialog" class="panel-dialog" aria-labelledby="dm-title" @click.self="close">
    <div class="dialog-body">
      <h2 id="dm-title" class="dialog-title">New private chat</h2>
      <div class="field">
        <label for="dm-search">Find someone by display name</label>
        <input id="dm-search" v-model="query" maxlength="30" autocomplete="off" placeholder="Start typing a name" />
      </div>

      <ul v-if="results.length" class="results">
        <li v-for="u in results" :key="u.id">
          <button type="button" class="result" @click="start(u)">
            <span>{{ u.displayName }}</span>
            <span class="go">Message</span>
          </button>
        </li>
      </ul>
      <p v-else-if="searched" class="hint">No one found with a name starting "{{ query.trim() }}".</p>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div class="dialog-actions">
        <button type="button" class="secondary small" @click="close">Cancel</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.results { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; max-height: 18rem; overflow-y: auto; }
.result {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--bg);
  color: var(--text);
  box-shadow: none;
  border: var(--rule-thin);
  font-stretch: 100%;
  font-weight: 700;
  text-align: left;
}
.result:active:not(:disabled) { transform: none; }
.go { font-size: var(--step--1); text-decoration: underline; text-decoration-thickness: 2px; }
</style>
