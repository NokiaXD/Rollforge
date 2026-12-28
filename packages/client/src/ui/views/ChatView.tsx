import { useEffect, useRef } from "preact/hooks";
import { FaComments } from "react-icons/fa6";
import { LuDices, LuSend } from "react-icons/lu";
import { messages, chatDraft, chatRollMode } from "../../state/chat";
import { sendChatMessage } from "../../net/socket";
import { lastError } from "../../state/scene";
import type { DiceResult, RollMode } from "@rollforge/protocol";
import { listChatAccessories } from "../../extensions/clientChatAccessories";
import { getChatCardRenderer } from "../../extensions/clientChatCards";
import { sanitizeChatHtml } from "./sanitizeChatHtml";

function RollHero({ result }: { result: DiceResult }) {
  return (
    <div class="mt-1.5 flex items-center justify-between gap-3 rounded-[var(--rf-r-sm)] bg-[var(--rf-surface-low)] px-3 py-2.5">
      <div class="min-w-0 space-y-0.5 text-[10.5px]">
        {result.terms.map((diceTerm, termIndex) => (
          <div key={termIndex} class="font-mono text-[var(--rf-on-surface-variant)] wrap-break-word">
            <span class="font-semibold text-[var(--rf-on-surface)]">
              {diceTerm.roll.sign === -1 ? "−" : termIndex > 0 ? "+" : ""}
              {diceTerm.roll.count}d{diceTerm.roll.sides || "F"}
              {diceTerm.roll.kept !== undefined ? `k${diceTerm.roll.kept}` : ""}
            </span>{" "}
            <span>[</span>
            {diceTerm.rolls.map((diceResult, idx) => {
              const kept =
                diceTerm.kept.includes(diceResult) &&
                diceTerm.kept.filter((k) => k === diceResult).length >=
                  diceTerm.rolls.slice(0, idx + 1).filter((x) => x === diceResult).length;
              return (
                <span
                  key={idx}
                  class={
                    kept
                      ? "font-bold text-[var(--rf-success)]"
                      : "line-through text-[var(--rf-error)] opacity-65"
                  }
                >
                  {diceResult}
                  {idx < diceTerm.rolls.length - 1 ? ", " : ""}
                </span>
              );
            })}
            <span>]</span>
          </div>
        ))}
        {result.modifier !== 0 && (
          <div class="font-mono text-[var(--rf-on-surface-variant)]">
            mod {result.modifier > 0 ? `+${result.modifier}` : result.modifier}
          </div>
        )}
      </div>
      <div class="rf-display-title shrink-0 text-[26px] font-extrabold leading-none text-[var(--rf-primary)] tabular-nums">
        {result.total}
      </div>
    </div>
  );
}

export function ChatView() {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [messages.value.length]);

  const onSubmit = (e: Event) => {
    e.preventDefault();
    let text = chatDraft.value.trim();
    if (!text) return;
    const mode = chatRollMode.value;
    if (mode !== "public" && /^\/roll\b/i.test(text)) {
      const cmd = mode === "gm" ? "/gmroll" : mode === "blind" ? "/broll" : "/selfroll";
      text = text.replace(/^\/roll\b/i, cmd);
    }
    sendChatMessage(text, undefined, mode);
    chatDraft.value = "";
  };

  const quickRoll = () => {
    const mode = chatRollMode.value;
    const cmd =
      mode === "gm" ? "/gmroll 1d20" : mode === "blind" ? "/broll 1d20" : mode === "self" ? "/selfroll 1d20" : "/roll 1d20";
    sendChatMessage(cmd, undefined, mode);
  };

  const list = messages.value;
  const errBanner = lastError.value
    ? lastError.value.startsWith("SendChatMessage")
      ? lastError.value
      : null
    : null;

  return (
    <div class="flex h-full flex-col bg-transparent text-xs text-[var(--rf-on-surface)]">
      <div ref={listRef} class="chat-scroll flex-1 space-y-2.5 overflow-y-auto px-3 pb-3 pt-1">
        {list.length === 0 ? (
          <div class="flex h-full flex-col items-center justify-center p-4 text-center text-[var(--rf-on-surface-variant)]">
            <FaComments className="mb-2 h-7 w-7 opacity-45" aria-hidden="true" />
            <p class="font-bold text-[var(--rf-on-surface)]">Sin mensajes aún</p>
            <p class="mt-1 text-[11px] opacity-80">
              Escribe{" "}
              <code class="rounded bg-[var(--rf-surface-high)] px-1.5 py-0.5 font-mono text-[var(--rf-primary)]">
                /roll 1d20
              </code>{" "}
              o conversa con el grupo.
            </p>
          </div>
        ) : (
          list.map((m) => {
            const isRoll = m.kind === "roll";
            const cardReg = m.card
              ? getChatCardRenderer(m.card.extensionId, m.card.kind)
              : undefined;
            const cardTone = m.whisperTo
              ? "bg-[color-mix(in_srgb,var(--rf-tertiary-container)_48%,var(--rf-surface-high))]"
              : isRoll
                ? "bg-[color-mix(in_srgb,var(--rf-primary-container)_28%,var(--rf-surface-high))]"
                : "bg-[var(--rf-surface-high)]";

            return (
              <div
                key={`${m.seq}-${m.id}`}
                data-chat-message-id={m.id}
                class={`rounded-[var(--rf-r-md)] p-2.5 text-[12px] leading-relaxed ${cardTone}`}
                style={{ clipPath: "var(--rf-card-notch)" }}
              >
                <div class="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <span class="truncate font-bold text-[var(--rf-on-surface)]">
                      {m.username}
                    </span>
                    <span
                      class={`shrink-0 rounded-[var(--rf-r-pill)] px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide ${
                        m.role === "GM"
                          ? "bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] text-[var(--rf-warning)]"
                          : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]"
                      }`}
                    >
                      {m.role}
                    </span>
                    {m.actor?.type === "character" && (
                      <span class="truncate rounded-[var(--rf-r-pill)] bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] px-1.5 text-[9.5px] font-bold text-[var(--rf-success)]">
                        {m.actor.name}
                      </span>
                    )}
                  </div>
                  <div class="flex shrink-0 items-center gap-1">
                    {m.whisperTo && (
                      <span class="font-bold text-[var(--rf-tertiary)]">→ {m.whisperTo}</span>
                    )}
                    {m.rollMode && m.rollMode !== "public" && (
                      <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-1.5 py-0.2 text-[9px] font-bold uppercase text-[var(--rf-on-surface-variant)]">
                        {m.rollMode === "blind"
                          ? "Ciego"
                          : m.rollMode === "gm"
                            ? "GM"
                            : "Privado"}
                      </span>
                    )}
                  </div>
                </div>

                {m.blinded ? (
                  <div class="italic text-[var(--rf-tertiary)]">{m.text}</div>
                ) : /<\/?[a-z][\s\S]*>/i.test(m.text) ? (
                  <div
                    class="wrap-break-word text-[var(--rf-on-surface-variant)]"
                    dangerouslySetInnerHTML={{ __html: sanitizeChatHtml(m.text) }}
                  />
                ) : (
                  <div
                    class={`wrap-break-word whitespace-pre-wrap ${
                      isRoll
                        ? "font-mono text-[11px] text-[var(--rf-on-surface-variant)]"
                        : "text-[var(--rf-on-surface-variant)]"
                    }`}
                  >
                    {m.text}
                  </div>
                )}

                {/*
                  A registered card (e.g. CPR's rollcard) already renders the
                  dice and the total — the raw RollHero would just duplicate it
                  as a bare "result with nothing" box on top.
                */}
                {isRoll && !m.blinded && m.result && !cardReg && <RollHero result={m.result} />}

                {cardReg &&
                  (() => {
                    const Card = cardReg.component;
                    return (
                      <div class="mt-2 pt-2 border-t border-[var(--rf-outline-variant)]">
                        <Card api={cardReg.api} message={m} />
                      </div>
                    );
                  })()}
              </div>
            );
          })
        )}
      </div>

      {errBanner && (
        <div class="bg-[var(--rf-error-container)] px-3 py-1.5 text-xs font-medium text-[var(--rf-on-error-container)]">
          {errBanner}
        </div>
      )}

      {listChatAccessories().map(({ accessory, api }) => {
        const Accessory = accessory.component;
        return <Accessory key={accessory.id} api={api} />;
      })}

      {/* Composer */}
      <form
        onSubmit={onSubmit}
        class="flex flex-col gap-2 bg-[var(--rf-surface-low)] p-3"
      >
        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={quickRoll}
            title="Tirada rápida 1d20"
            class="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-2.5 text-[10.5px] font-bold text-[var(--rf-on-primary-container)] hover:brightness-110 transition-all cursor-pointer"
          >
            <LuDices className="h-3.5 w-3.5" aria-hidden="true" />
            <span>1d20</span>
          </button>
          {(
            [
              ["public", "Público"],
              ["gm", "GM"],
              ["blind", "Ciego"],
              ["self", "Yo"],
            ] as Array<[RollMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                chatRollMode.value = mode;
              }}
              class={`h-7 shrink-0 rounded-[var(--rf-r-pill)] px-2.5 text-[10.5px] font-bold transition-colors cursor-pointer ${
                chatRollMode.value === mode
                  ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  : "bg-[var(--rf-surface-high)] text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div class="flex items-center gap-2">
          <input
            class="h-10 flex-1 rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-4 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)]/65 outline-none focus:border-[var(--rf-primary)]"
            value={chatDraft.value}
            onInput={(e) => (chatDraft.value = (e.target as HTMLInputElement).value)}
            placeholder="Mensaje o /roll 3d6…"
            maxLength={2000}
          />
          <button
            type="submit"
            class="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] text-[var(--rf-on-primary)] transition-transform active:scale-90 hover:brightness-105 cursor-pointer"
            title="Enviar"
          >
            <LuSend className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
