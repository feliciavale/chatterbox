import { ref } from "vue";

// light | dark | system (follow the device setting)
export const THEMES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "Match my device" },
];

const STORAGE_KEY = "theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");

function readSaved() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return THEMES.some((t) => t.id === saved) ? saved : "system";
  } catch {
    return "system";
  }
}

export const theme = ref(readSaved());

function paint() {
  const dark = theme.value === "dark" || (theme.value === "system" && media.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function applyTheme(id) {
  theme.value = THEMES.some((t) => t.id === id) ? id : "system";
  paint();
  try {
    localStorage.setItem(STORAGE_KEY, theme.value);
  } catch {
    /* storage unavailable: the theme still applies for this visit */
  }
}

// Follow the device when "Match my device" is chosen
media.addEventListener("change", () => {
  if (theme.value === "system") paint();
});
