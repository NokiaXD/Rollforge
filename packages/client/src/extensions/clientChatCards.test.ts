import { describe, it, expect, afterEach } from "vitest";
import type { ClientExtensionAPI } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import {
  clearChatCardRenderers,
  getChatCardRenderer,
  registerChatCardRenderer,
} from "./clientChatCards";
import { documents, listDocumentChildren } from "../state/documents";
import { httpDeleteDocument, httpFetchChildren } from "./documentTransport";

describe("client extensions additions", () => {
  afterEach(() => {
    clearChatCardRenderers();
    documents.value = new Map();
  });

  it("registers and resolves chat card renderers by extensionId and kind", () => {
    const Comp = () => null;
    const fakeApi = {} as ClientExtensionAPI;
    registerChatCardRenderer({
      extensionId: "cpr",
      kind: "damage-card",
      component: Comp,
      api: fakeApi,
    });

    const found = getChatCardRenderer("cpr", "damage-card");
    expect(found?.component).toBe(Comp);
    expect(getChatCardRenderer("cpr", "other")).toBeUndefined();
  });

  it("lists children by parentId and optional type from the client signal store", () => {
    const makeDoc = (id: string, type: string, parentId?: string): Document => ({
      id,
      type,
      name: id,
      ...(parentId !== undefined ? { parentId } : {}),
      system: {},
      flags: {},
      ownership: {},
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 0,
    });

    documents.value = new Map([
      ["actor-1", makeDoc("actor-1", "cpr-character")],
      ["item-1", makeDoc("item-1", "cpr-weapon", "actor-1")],
      ["item-2", makeDoc("item-2", "cpr-skill", "actor-1")],
      ["item-3", makeDoc("item-3", "cpr-weapon", "actor-2")],
    ]);

    expect(listDocumentChildren("actor-1").map((d) => d.id)).toEqual(["item-1", "item-2"]);
    expect(listDocumentChildren("actor-1", "cpr-weapon").map((d) => d.id)).toEqual(["item-1"]);
  });

  it("translates httpDeleteDocument and httpFetchChildren responses", async () => {
    const okDelete = await httpDeleteDocument("doc-1", async () => new Response(null, { status: 204 }));
    expect(okDelete).toEqual({ ok: true });

    await expect(
      httpDeleteDocument("doc-1", async () => new Response(null, { status: 403 })),
    ).rejects.toMatchObject({ reason: "forbidden" });

    const children = await httpFetchChildren(
      "actor-1",
      "cpr-weapon",
      async () => new Response(JSON.stringify([{ id: "w1" }]), { status: 200 }),
    );
    expect(children).toEqual([{ id: "w1" }]);
  });
});
