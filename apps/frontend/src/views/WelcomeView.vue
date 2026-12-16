<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import AuthLayout from "../components/AuthLayout.vue";
import { api } from "../api.js";
import { session, signOut, homeFor } from "../session.js";

const router = useRouter();

// Suggest a name from Google or the email address, keeping only allowed characters
const suggestion = (session.user?.nameHint || "")
  .replace(/[^\p{L}\p{N}_.\- ]/gu, "")
  .trim()
  .slice(0, 30);

const name = ref(suggestion);
const error = ref("");
const busy = ref(false);

async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const res = await api("/me/display-name", { method: "POST", body: { displayName: name.value } });
    session.user = res.user;
    router.replace(homeFor(session.user));
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}

async function leave() {
  await signOut();
  router.replace("/login");
}
</script>

<template>
  <AuthLayout>
    <h1 class="auth-title">Choose your display name</h1>
    <p class="auth-lead">
      People see this name next to your messages. You can change it later in Settings.
    </p>

    <form class="auth-form" @submit.prevent="save">
      <label for="display-name">Display name</label>
      <input
        id="display-name"
        v-model="name"
        minlength="2"
        maxlength="30"
        autocomplete="nickname"
        aria-describedby="name-hint"
        required
      />
      <p id="name-hint" class="hint">2 to 30 characters: letters, numbers, spaces, dots, dashes or underscores.</p>
      <button type="submit" :disabled="busy || name.trim().length < 2">
        {{ busy ? "Saving" : "Continue" }}
      </button>
    </form>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <template #foot>
      Signed in as {{ session.user?.email }}.
      <button type="button" class="text-button" @click="leave">Sign out</button>
    </template>
  </AuthLayout>
</template>
