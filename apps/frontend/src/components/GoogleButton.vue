<script setup>
import { ref, onMounted } from "vue";

const props = defineProps({ clientId: { type: String, required: true } });
const emit = defineEmits(["credential"]);

const el = ref(null);
const loadFailed = ref(false);
const SCRIPT_SRC = "https://accounts.google.com/gsi/client";

// Load Google's sign-in script once, only on pages that show the button
function loadScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  let script = document.querySelector(`script[src="${SCRIPT_SRC}"]`);
  if (!script) {
    script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    document.head.appendChild(script);
  }
  return new Promise((resolve, reject) => {
    script.addEventListener("load", resolve, { once: true });
    script.addEventListener("error", reject, { once: true });
  });
}

onMounted(async () => {
  try {
    await loadScript();
    const dark = document.documentElement.dataset.theme === "dark";
    window.google.accounts.id.initialize({
      client_id: props.clientId,
      callback: (response) => emit("credential", response.credential),
      ux_mode: "popup",
    });
    window.google.accounts.id.renderButton(el.value, {
      type: "standard",
      theme: dark ? "filled_black" : "outline",
      size: "large",
      shape: "rectangular",
      text: "continue_with",
      logo_alignment: "left",
      // Google allows 200 to 400 pixels; fill the box up to that
      width: Math.max(200, Math.min(Math.floor(el.value.clientWidth) || 400, 400)),
    });
  } catch {
    loadFailed.value = true;
  }
});
</script>

<template>
  <div>
    <div v-show="!loadFailed" ref="el" class="google-slot"></div>
    <p v-if="loadFailed" class="form-error" role="alert">
      Google sign-in could not load. Check your connection and reload the page.
    </p>
  </div>
</template>

<style scoped>
.google-slot { min-height: 44px; width: 100%; display: flex; justify-content: center; }
</style>
