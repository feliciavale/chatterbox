<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import AuthLayout from "../components/AuthLayout.vue";
import GoogleButton from "../components/GoogleButton.vue";
import { api } from "../api.js";
import { session, loadSession, homeFor } from "../session.js";
import { site } from "../config.js";

const router = useRouter();
const error = ref("");
const busy = ref(false);

async function onGoogleCredential(credential) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await api("/auth/google", { method: "POST", body: { credential } });
    await loadSession(true);
    router.replace(homeFor(session.user));
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AuthLayout>
    <h1 class="auth-title">Sign in</h1>
    <p class="auth-lead">Use your Google account. New here? The same button makes your account.</p>

    <GoogleButton v-if="session.googleClientId" :client-id="session.googleClientId" @credential="onGoogleCredential" />
    <p v-else class="form-error" role="alert">
      Google sign-in is not set up on this server yet. The site owner needs to add a Google
      Client ID before anyone can sign in.
    </p>

    <p v-if="busy" class="form-ok" role="status">Signing you in.</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <p class="shares">
      Google shares your name and email address with {{ site.name }}. Your email stays private,
      and nothing is posted to your Google account.
    </p>

    <template #foot>
      By continuing you agree to the <RouterLink to="/terms">terms</RouterLink>
      and the <RouterLink to="/privacy">privacy policy</RouterLink>.
    </template>
  </AuthLayout>
</template>

<style scoped>
.shares {
  margin-top: 1.5rem;
  padding-top: 1rem;
  border-top: var(--rule-thin);
  font-size: var(--step--1);
  line-height: 1.5;
  color: var(--muted);
  font-weight: 600;
}
</style>
