<script setup>
import { ref } from "vue";
import { TEXT_SIZES, textSize, applyTextSize } from "../settings.js";
import { THEMES, theme, applyTheme } from "../theme.js";
import { session } from "../session.js";
import { api } from "../api.js";

const emit = defineEmits(["name-changed", "sign-out"]);

const dialog = ref(null);
const name = ref("");
const nameError = ref("");
const nameSaved = ref(false);
const saving = ref(false);

defineExpose({
  open() {
    name.value = session.user?.displayName || "";
    nameError.value = "";
    nameSaved.value = false;
    dialog.value?.showModal();
  },
});

const close = () => dialog.value?.close();

async function saveName() {
  const next = name.value.trim();
  if (saving.value || next === session.user?.displayName) return;
  saving.value = true;
  nameError.value = "";
  nameSaved.value = false;
  try {
    const res = await api("/me/display-name", { method: "POST", body: { displayName: next } });
    session.user = res.user;
    nameSaved.value = true;
    emit("name-changed");
  } catch (err) {
    nameError.value = err.message;
  } finally {
    saving.value = false;
  }
}

function signOut() {
  close();
  emit("sign-out");
}
</script>

<template>
  <dialog ref="dialog" class="panel-dialog" aria-labelledby="app-settings-title" @click.self="close">
    <div class="dialog-body">
      <h2 id="app-settings-title" class="dialog-title">Settings</h2>

      <form class="field" @submit.prevent="saveName">
        <label for="settings-name">Display name</label>
        <div class="row">
          <input id="settings-name" v-model="name" minlength="2" maxlength="30" autocomplete="nickname" class="grow" required />
          <button type="submit" :disabled="saving || name.trim().length < 2 || name.trim() === session.user?.displayName">
            {{ saving ? "Saving" : "Save name" }}
          </button>
        </div>
        <p v-if="nameError" class="form-error" role="alert">{{ nameError }}</p>
        <p v-else-if="nameSaved" class="form-ok" role="status">Name saved. New messages use it.</p>
        <p v-else class="hint">Shown in every box and private chat. Messages you already sent keep the old name.</p>
      </form>

      <fieldset>
        <legend>Appearance</legend>
        <div class="options">
          <label v-for="t in THEMES" :key="t.id" class="option" :class="{ selected: theme === t.id }">
            <input type="radio" name="theme" :value="t.id" :checked="theme === t.id" @change="applyTheme(t.id)" />
            <span>{{ t.label }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Text size</legend>
        <div class="options">
          <label v-for="s in TEXT_SIZES" :key="s.id" class="option" :class="{ selected: textSize === s.id }">
            <input type="radio" name="text-size" :value="s.id" :checked="textSize === s.id" @change="applyTextSize(s.id)" />
            <span :style="{ fontSize: `${s.scale}em` }">{{ s.label }}</span>
          </label>
        </div>
      </fieldset>
      <p class="hint">Appearance and text size are saved in this browser only.</p>

      <div class="account">
        <p>Signed in with Google as <strong>{{ session.user?.email }}</strong></p>
        <button type="button" class="secondary small" @click="signOut">Sign out</button>
      </div>

      <div class="dialog-actions">
        <button type="button" class="secondary" @click="close">Done</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.grow { flex: 1; min-width: 10rem; }
fieldset { border: 0; margin: 0; padding: 0; }
legend { font-weight: 800; margin-bottom: 0.5rem; padding: 0; }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.5rem; }
.option {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0.75rem;
  border: var(--rule-thin);
  cursor: pointer;
}
.option:hover { background: var(--highlight); color: var(--on-highlight); }
.option.selected { background: var(--accent); color: var(--on-accent); border: var(--rule); font-weight: 700; }
.option input { accent-color: var(--primary); width: 1.1rem; height: 1.1rem; margin: 0; }
.account {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  border-top: var(--rule);
  padding-top: 0.75rem;
  font-size: var(--step--1);
}
</style>
