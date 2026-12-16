<script setup>
import { site } from "../config.js";
import BrandLockup from "./BrandLockup.vue";

defineProps({ title: { type: String, required: true } });
</script>

<template>
  <div class="legal">
    <header class="legal-top">
      <RouterLink to="/" class="home">
        <BrandLockup size="small" />
      </RouterLink>
      <nav aria-label="Legal">
        <RouterLink to="/privacy">Privacy</RouterLink>
        <RouterLink to="/terms">Terms</RouterLink>
      </nav>
    </header>

    <main class="legal-body">
      <h1>{{ title }}</h1>
      <p class="updated">Last updated {{ site.legalUpdated }}</p>
      <slot />
      <p class="back"><RouterLink to="/">Back to {{ site.name }}</RouterLink></p>
    </main>
  </div>
</template>

<style scoped>
.legal { min-height: 100%; background: var(--bg); }
.legal-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem clamp(1rem, 4vw, 2.5rem);
  border-bottom: var(--rule);
}
.home { text-decoration: none; }
.home:hover { background: var(--highlight); }
.legal-top nav { display: flex; gap: 1.25rem; }
.legal-top nav a { color: var(--text); font-weight: 700; }
.legal-top nav a.router-link-exact-active { background: var(--accent); color: var(--on-accent); text-decoration: none; padding: 0 0.375rem; border: var(--rule-thin); }

.legal-body {
  max-width: 42rem;
  padding: 3rem clamp(1rem, 4vw, 2.5rem) 4rem;
  line-height: 1.6;
}
.legal-body h1 {
  font-size: var(--step-5);
  font-stretch: 125%;
  font-weight: 900;
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--heading);
  padding-bottom: 0.15em; /* room for descenders such as the y in policy */
}
.updated {
  display: inline-block;
  margin: 1.25rem 0 2.5rem;
  background: var(--highlight);
  color: var(--on-highlight);
  border: var(--rule-thin);
  padding: 0.125rem 0.5rem;
  font-weight: 700;
}
.legal-body :deep(h2) {
  font-size: var(--step-1);
  font-weight: 900;
  font-stretch: 115%;
  margin: 2.5rem 0 0.5rem;
  padding-top: 0.75rem;
  border-top: var(--rule);
}
.legal-body :deep(p) { margin: 0 0 0.875rem; }
.legal-body :deep(ul) { margin: 0 0 0.875rem; padding-left: 1.25rem; }
.legal-body :deep(li) { margin-bottom: 0.375rem; }
.legal-body :deep(li::marker) { color: var(--muted); }
.back { margin-top: 3rem; font-weight: 700; }

@media (max-width: 760px) {
  .legal-body h1 { font-size: var(--step-4); }
}
</style>
