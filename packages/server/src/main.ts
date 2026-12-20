import { createRollforgeServer, listen, type RollforgeServer } from "./server";
import { openWorldDb } from "./db/connection";
import { DocumentStore } from "./db/documentStore";
import { ChatStore } from "./db/chatStore";
import { ensureWorldDir, ensureWorldMetadata, readActiveWorldId, writeActiveWorldId } from "./db/worlds";
import { listAvailableExtensions } from "./extensions/loader";
import { VERSION } from "./version";
import { dirname, join } from "node:path";

const DATA_DIR = process.env.ROLLFORGE_DATA ?? "data";
const EXTENSIONS_DIR = process.env.ROLLFORGE_EXTENSIONS ?? join(DATA_DIR, "extensions");
const PORT = 3000;

let activeServer: RollforgeServer | null = null;
let switching = false;

async function bootWorld(worldId: string): Promise<void> {
  const dbPath = ensureWorldDir(DATA_DIR, worldId);
  const available = listAvailableExtensions(EXTENSIONS_DIR);
  const defaultModules = available.modules.map((m) => m.id);
  const meta = ensureWorldMetadata(DATA_DIR, worldId, defaultModules);
  writeActiveWorldId(DATA_DIR, worldId);

  // a single SQLite handle feeds both stores. openWorldDb rejects newer
  // schemas and runs migrations on first open.
  const db = openWorldDb(dbPath);
  const store = new DocumentStore(db);
  const chatStore = new ChatStore(db);

  const server = createRollforgeServer({
    dataDir: DATA_DIR,
    extensionsDir: EXTENSIONS_DIR,
    // images live next to the .db, so a campaign is one folder to copy or back up.
    uploadsDir: join(dirname(dbPath), "assets"),
    dbPath,
    store,
    chatStore,
    worldId,
    worldFilter: { system: meta.system, modules: meta.modules },
    onLaunchWorld: async (nextWorldId) => {
      if (switching) return;
      switching = true;
      try {
        console.log(`[rollforge/server] switching world -> ${nextWorldId}`);
        if (activeServer) {
          await activeServer.close();
          activeServer = null;
        }
        await bootWorld(nextWorldId);
      } finally {
        switching = false;
      }
    },
  });
  activeServer = server;
  const port = await listen(server, PORT);
  console.log(
    `[rollforge/server] v${VERSION} listening on :${port} (world: ${worldId}, system: ${meta.system ?? "none"}, db: ${dbPath})`,
  );
}

const initialWorldId = process.env.ROLLFORGE_WORLD ?? readActiveWorldId(DATA_DIR) ?? "default";
void bootWorld(initialWorldId);
