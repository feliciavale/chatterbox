<script setup>
import { ref, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import AuthLayout from "../components/AuthLayout.vue";
import { api } from "../api.js";

const route = useRoute();
const router = useRouter();
const code = String(route.params.code);

const box = ref(null);
const alreadyMember = ref(false);
const error = ref("");
const loading = ref(true);
const busy = ref(false);

onMounted(async () => {
  try {
    const res = await api(`/invites/${encodeURIComponent(code)}`);
    box.value = res.box;
    alreadyMember.value = res.alreadyMember;
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
});

async function join() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const res = await api(`/invites/${encodeURIComponent(code)}/accept`, { method: "POST" });
    router.replace(`/b/${res.boxId}`);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthLayout>
    <template v-if="loading">
      <h1 class="auth-title">Checking invite</h1>
    </template>

    <template v-else-if="box">
      <p class="invited-label">You are invited to</p>
      <h1 class="auth-title">{{ box.name }}</h1>
      <p v-if="box.description" class="auth-lead">{{ box.description }}</p>
      <p class="auth-lead">
        {{ box.memberCount }} {{ box.memberCount === 1 ? "member" : "members" }}.
        Everyone in the box can see your display name and what you post in its channels.
      </p>
      <button v-if="alreadyMember" type="button" class="wide" @click="router.replace(`/b/${box.id}`)">
        You are already in this box. Open it
      </button>
      <button v-else type="button" class="wide" :disabled="busy" @click="join">
        {{ busy ? "Joining" : `Join ${box.name}` }}
      </button>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <template v-else>
      <h1 class="auth-title">Invite not valid</h1>
      <p class="form-error" role="alert">{{ error }}</p>
      <p class="auth-switch">Ask someone in the box for a new link. <RouterLink to="/">Go to your boxes</RouterLink></p>
    </template>
  </AuthLayout>
</template>

<style scoped>
.invited-label { font-weight: 800; color: var(--muted); margin-bottom: 0.5rem; }
.wide { width: 100%; padding: 0.875rem 1.125rem; font-size: var(--step-1); margin-top: 0.5rem; }
</style>
