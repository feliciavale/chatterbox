<script setup>
import { ref, computed } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api.js";
import { loadBoxes } from "../chat.js";
import { session } from "../session.js";

const props = defineProps({ message: { type: Object, required: true } });
const router = useRouter();
const busy = ref(false);
const error = ref("");

const invite = computed(() => props.message.invite);
const forMe = computed(() => invite.value && invite.value.toUserId === session.user?.id);

async function respond(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const res = await api(`/direct-invites/${invite.value.id}/${action}`, { method: "POST" });
    invite.value.status = res.status;
    if (res.status === "accepted") {
      await loadBoxes();
      router.push(`/b/${res.boxId}`);
    }
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="invite-card">
    <template v-if="!invite">
      <p class="line">This invite is no longer available. The box was deleted.</p>
    </template>

    <template v-else-if="forMe">
      <p class="line">{{ message.username }} invited you to join</p>
      <p class="box-name">{{ invite.boxName }}</p>
      <div v-if="invite.status === 'pending'" class="actions">
        <button type="button" :disabled="busy" @click="respond('accept')">{{ busy ? "Joining" : "Join box" }}</button>
        <button type="button" class="secondary" :disabled="busy" @click="respond('decline')">Decline</button>
      </div>
      <p v-else-if="invite.status === 'accepted'" class="state">
        You joined. <RouterLink :to="`/b/${invite.boxId}`">Open {{ invite.boxName }}</RouterLink>
      </p>
      <p v-else-if="invite.status === 'declined'" class="state">You declined this invite.</p>
      <p v-else class="state">This invite is no longer valid.</p>
    </template>

    <template v-else>
      <p class="line">{{ message.body }}</p>
      <p class="state">
        <template v-if="invite.status === 'pending'">Waiting for a reply.</template>
        <template v-else-if="invite.status === 'accepted'">Accepted. They are now in {{ invite.boxName }}.</template>
        <template v-else-if="invite.status === 'declined'">Declined.</template>
        <template v-else>No longer valid.</template>
      </p>
    </template>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.invite-card {
  margin-top: 0.375rem;
  max-width: 26rem;
  border: var(--rule);
  box-shadow: var(--shadow-small);
  background: var(--bg);
  color: var(--text);
  padding: 0.875rem 1rem;
  display: grid;
  gap: 0.375rem;
}
.line { font-weight: 600; }
.box-name {
  font-size: var(--step-2);
  font-weight: 900;
  font-stretch: 125%;
  line-height: 1.1;
  color: var(--heading);
  padding-bottom: 0.08em;
  overflow-wrap: anywhere;
}
.actions { display: flex; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.375rem; }
.state { font-weight: 700; color: var(--muted); }
</style>
