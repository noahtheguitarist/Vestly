// Minimal event bus so any page can open the global chat widget with a
// prefilled prompt (e.g. "Ask AI about this" on a security detail page)
// without threading chat state through the component tree.
export const CHAT_OPEN_EVENT = "ia-chat-open";

export function openChatWithPrompt(prompt: string) {
  window.dispatchEvent(new CustomEvent(CHAT_OPEN_EVENT, { detail: { prompt } }));
}
