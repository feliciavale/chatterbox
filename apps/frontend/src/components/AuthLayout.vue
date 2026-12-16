<script setup>
import BrandLockup from "./BrandLockup.vue";

const features = [
  { name: "Boxes", text: "Groups you create, or join with an invite." },
  { name: "Channels", text: "Separate topics inside each box." },
  { name: "Private chats", text: "One-to-one messages with anyone here." },
];
</script>

<template>
  <div class="auth-shell">
    <aside class="auth-rail">
      <BrandLockup size="large" />
      <div class="features">
        <p class="features-label">Inside Chatter Box</p>
        <ul>
          <li v-for="f in features" :key="f.name">
            <span class="feature-name">{{ f.name }}</span>
            <span class="feature-text">{{ f.text }}</span>
          </li>
        </ul>
      </div>
      <p class="rail-links">
        <RouterLink to="/privacy">Privacy</RouterLink>
        <RouterLink to="/terms">Terms</RouterLink>
      </p>
    </aside>

    <main class="auth-main">
      <div class="auth-panel">
        <div class="panel-body">
          <slot />
        </div>
        <div v-if="$slots.foot" class="panel-foot">
          <slot name="foot" />
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.auth-shell {
  min-height: 100%;
  display: grid;
  grid-template-columns: 17rem 1fr;
}

/* ---------- Left column ---------- */
.auth-rail {
  background: var(--bg);
  border-right: var(--rule);
  padding: 1.25rem 1.5rem;
  display: flex;
  flex-direction: column;
}
.auth-rail > .lockup { align-self: flex-start; }
.features { margin-top: 3rem; }
.features-label {
  display: inline-block;
  font-size: var(--step--1);
  font-weight: 800;
  background: var(--highlight);
  color: var(--on-highlight);
  border: var(--rule-thin);
  padding: 0.125rem 0.5rem;
  margin-bottom: 1rem;
}
.features ul { list-style: none; margin: 0; padding: 0; border-top: var(--rule-thin); }
.features li {
  display: grid;
  gap: 0.25rem;
  padding: 0.875rem 0;
  border-bottom: var(--rule-thin);
}
.feature-name { font-size: var(--step-1); font-weight: 900; font-stretch: 112%; line-height: 1.1; }
.feature-text { font-size: var(--step--1); line-height: 1.4; color: var(--muted); font-weight: 700; }
.rail-links { margin-top: auto; padding-top: 2rem; font-size: var(--step--1); }
.rail-links a { color: var(--text); margin-right: 1rem; font-weight: 700; }

/* ---------- Card ---------- */
.auth-main {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2.5rem 1.5rem;
}
.auth-panel {
  width: 100%;
  /* content area = 400px, the widest Google button, so the button lines up with the text */
  max-width: calc(400px + 4rem + 6px);
  background: var(--bg);
  border: var(--rule);
  box-shadow: var(--shadow);
}
.panel-body { padding: 2rem; }
.panel-foot {
  border-top: var(--rule);
  background: var(--highlight);
  color: var(--on-highlight);
  padding: 0.875rem 2rem;
  font-size: var(--step--1);
  font-weight: 700;
  line-height: 1.5;
}
.panel-foot :deep(a),
.panel-foot :deep(.text-button) { color: var(--on-highlight); font-size: inherit; }
/* The strip is already the highlight colour, so hover inverts it instead */
.panel-foot :deep(a:hover),
.panel-foot :deep(.text-button:hover:not(:disabled)) { background: var(--on-highlight); color: var(--highlight); }

@media (max-width: 760px) {
  .auth-shell { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .auth-rail {
    padding: 0.75rem 1rem;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    border-right: 0;
    border-bottom: var(--rule);
  }
  .features { display: none; }
  .rail-links { margin-top: 0; padding-top: 0; }
  .auth-main { align-items: flex-start; padding: 1.5rem 1rem 2rem; }
  .auth-panel { box-shadow: var(--shadow-small); }
  .panel-body { padding: 1.25rem; }
  .panel-foot { padding: 0.75rem 1.25rem; }
}
</style>
