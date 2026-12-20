import { signal } from "@preact/signals";
import type { ChatMessageEvent, RollMode } from "@rollforge/protocol";

// messages are the rendered list. chatOpen is the panel toggle and
// chatDraft holds the in-progress input so refreshes don't lose pending text.
export const messages = signal<ChatMessageEvent[]>([]);
export const chatOpen = signal<boolean>(true);
export const chatDraft = signal<string>("");
export const chatRollMode = signal<RollMode>("public");

export function appendMessage(m: ChatMessageEvent): void {
  messages.value = [...messages.value, m];
}

export function updateMessage(m: ChatMessageEvent): void {
  const idx = messages.value.findIndex((msg) => msg.id === m.id);
  if (idx < 0) return;
  const next = [...messages.value];
  next[idx] = m;
  messages.value = next;
}

export function removeMessage(id: string): void {
  if (!messages.value.some((msg) => msg.id === id)) return;
  messages.value = messages.value.filter((msg) => msg.id !== id);
}

export function replaceMessages(history: ChatMessageEvent[]): void {
  messages.value = [...history];
}

export function toggleChat(force?: boolean): void {
  chatOpen.value = force ?? !chatOpen.value;
}
