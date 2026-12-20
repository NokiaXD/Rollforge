import type { ExtensionManifest } from "@rollforge/protocol";
import { CommandRejection, type ServerExtensionAPI } from "@rollforge/extension-api";

export const manifest: ExtensionManifest = {
  id: "core-chat-dice",
  name: "Core Chat and Dice",
  version: "0.1.0",
  engines: { core: ">=0.1.0" },
  builtin: true,
  activationEvents: [
    "onCommand:roll",
    "onCommand:gmroll",
    "onCommand:gmr",
    "onCommand:broll",
    "onCommand:br",
    "onCommand:blindroll",
    "onCommand:selfroll",
    "onCommand:sr",
    "onCommand:w",
    "onCommand:whisper",
    "onCommand:table",
  ],
  contributes: {
    chatCommands: [
      {
        name: "roll",
        description: "Roll dice using standard notation",
        requiredPermission: "Player",
      },
      {
        name: "gmroll",
        description: "Roll dice visible only to you and the GM",
        requiredPermission: "Player",
      },
      {
        name: "gmr",
        description: "Alias for /gmroll",
        requiredPermission: "Player",
      },
      {
        name: "broll",
        description: "Blind roll visible only to the GM",
        requiredPermission: "Player",
      },
      {
        name: "br",
        description: "Alias for /broll",
        requiredPermission: "Player",
      },
      {
        name: "blindroll",
        description: "Alias for /broll",
        requiredPermission: "Player",
      },
      {
        name: "selfroll",
        description: "Private roll visible only to you",
        requiredPermission: "Player",
      },
      {
        name: "sr",
        description: "Alias for /selfroll",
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
  const makeRollHandler =
    (rollMode: "public" | "gm" | "blind" | "self") =>
    async ({ rest }: { args: string[]; rest: string }, ctx: { userId: string; isGM: boolean }) => {
      const notation = rest.replace(/\s+/g, "");
      if (!notation) {
        throw new CommandRejection("not-a-command");
      }
      const result = await api.dice.roll(notation, { userId: ctx.userId });
      await api.chat.send(notation, {
        kind: "roll",
        rollMode,
        rolls: result.terms.map((t) => t.roll),
        result,
      });
    };

  const rollHandler = makeRollHandler("public");
  const gmRollHandler = makeRollHandler("gm");
  const blindRollHandler = makeRollHandler("blind");
  const selfRollHandler = makeRollHandler("self");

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

  for (const name of ["gmroll", "gmr"] as const) {
    api.chat.registerCommand({
      name,
      description: "Roll dice visible only to you and the GM",
      requiredPermission: "Player",
      handler: gmRollHandler,
    });
  }

  for (const name of ["broll", "br", "blindroll"] as const) {
    api.chat.registerCommand({
      name,
      description: "Blind roll visible only to the GM",
      requiredPermission: "Player",
      handler: blindRollHandler,
    });
  }

  for (const name of ["selfroll", "sr"] as const) {
    api.chat.registerCommand({
      name,
      description: "Private roll visible only to you",
      requiredPermission: "Player",
      handler: selfRollHandler,
    });
  }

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
      const byId = await api.documents.get(query);
      let table = byId?.type === "RollTable" ? byId : undefined;
      if (!table) {
        const lower = query.toLowerCase();
        const { items: matches } = await api.documents.query("RollTable", (t) =>
          t.name.toLowerCase().includes(lower),
        );
        table =
          matches.find((t) => t.name.toLowerCase() === lower) ??
          matches[0];
      }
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
