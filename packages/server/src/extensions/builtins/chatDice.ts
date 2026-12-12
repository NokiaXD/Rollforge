import type { ExtensionManifest } from "@rollforge/protocol";
import { CommandRejection, type ServerExtensionAPI } from "@rollforge/extension-api";

export const manifest: ExtensionManifest = {
  id: "core-chat-dice",
  name: "Core Chat and Dice",
  version: "0.1.0",
  engines: { core: ">=0.1.0" },
  builtin: true,
  activationEvents: ["onCommand:roll", "onCommand:w", "onCommand:whisper", "onCommand:table"],
  contributes: {
    chatCommands: [
      {
        name: "roll",
        description: "Roll dice using standard notation",
        requiredPermission: "Player",
      },
      {
        name: "w",
        description: "Whisper message to another user",
        requiredPermission: "Player",
      },
      {
        name: "whisper",
        description: "Whisper message to another user",
        requiredPermission: "Player",
      },
      {
        name: "table",
        description: "Roll on a RollTable by id or name",
        requiredPermission: "Player",
      },
    ],
  },
};

export function activate(api: ServerExtensionAPI): void {
  const rollHandler = async (
    { rest }: { args: string[]; rest: string },
    ctx: { userId: string; isGM: boolean }
  ) => {
    const notation = rest.replace(/\s+/g, "");
    if (!notation) {
      throw new CommandRejection("not-a-command");
    }
    const result = await api.dice.roll(notation, { userId: ctx.userId });
    await api.chat.send(notation, {
      kind: "roll",
      rolls: result.terms.map((t) => t.roll),
      result,
    });
  };

  const whisperHandler = async (
    { args, rest }: { args: string[]; rest: string },
    _ctx: { userId: string; isGM: boolean }
  ) => {
    if (args.length < 2) {
      throw new CommandRejection("not-a-command");
    }
    const recipientName = args[0]!;
    const recipient = api.users.findByName(recipientName);
    if (!recipient) {
      throw new CommandRejection("not-found");
    }

    const idx = rest.indexOf(recipientName);
    const body = rest.slice(idx + recipientName.length).trimStart();
    await api.chat.send(body, {
      to: recipient.id,
      kind: "whisper",
    });
  };

  api.chat.registerCommand({
    name: "roll",
    description: "Roll dice using standard notation",
    requiredPermission: "Player",
    handler: rollHandler,
  });

  api.chat.registerCommand({
    name: "w",
    description: "Whisper message to another user",
    requiredPermission: "Player",
    handler: whisperHandler,
  });

  api.chat.registerCommand({
    name: "whisper",
    description: "Whisper message to another user",
    requiredPermission: "Player",
    handler: whisperHandler,
  });

  api.chat.registerCommand({
    name: "table",
    description: "Roll on a RollTable by id or name",
    requiredPermission: "Player",
    handler: async ({ rest }, ctx) => {
      const query = rest.trim();
      if (!query) throw new CommandRejection("not-a-command");
      const tables = await api.documents.list("RollTable");
      const lower = query.toLowerCase();
      const table =
        tables.find((t) => t.id === query) ??
        tables.find((t) => t.name.toLowerCase() === lower) ??
        tables.find((t) => t.name.toLowerCase().includes(lower));
      if (!table) throw new CommandRejection("not-found");
      const sys = (table.system ?? {}) as {
        formula?: string;
        rows?: Array<{ min: number; max: number; text: string }>;
      };
      const formula = typeof sys.formula === "string" && sys.formula.trim() ? sys.formula.trim() : "1d100";
      const result = await api.dice.roll(formula, { userId: ctx.userId });
      const rows = Array.isArray(sys.rows) ? sys.rows : [];
      const hit = rows.find((r) => result.total >= r.min && result.total <= r.max);
      const outcome = hit ? hit.text : `(sin resultado para ${result.total})`;
      await api.chat.send(`[${table.name}] (${formula} = ${result.total}) → ${outcome}`, {
        kind: "roll",
        rolls: result.terms.map((t) => t.roll),
        result,
      });
    },
  });
}

export function deactivate(): void {
  // Cleaned up defensibly by ExtensionManager
}
