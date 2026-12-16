import { ref } from "vue";

// Every size in the app is in rem, so changing the root font size scales all text.
export const TEXT_SIZES = [
  { id: "small", label: "Small", scale: 0.875 },
  { id: "default", label: "Default", scale: 1 },
  { id: "large", label: "Large", scale: 1.125 },
  { id: "larger", label: "Larger", scale: 1.25 },
];

const STORAGE_KEY = "textSize";

function readSaved() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return TEXT_SIZES.some((s) => s.id === saved) ? saved : "default";
  } catch {
    return "default";
  }
}

export const textSize = ref(readSaved());

export function applyTextSize(id) {
  const size = TEXT_SIZES.find((s) => s.id === id) || TEXT_SIZES[1];
  textSize.value = size.id;
  document.documentElement.style.fontSize = `${size.scale * 100}%`;
  try {
    localStorage.setItem(STORAGE_KEY, size.id);
  } catch {
    /* storage unavailable: the setting still applies for this visit */
  }
}
