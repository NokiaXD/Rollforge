# CPR styles

Source CSS for the Cyberpunk RED extension. Edit files here, never
`packages/cpr/assets/css/cpr.css` (generated) or `assets/icons/...`.

`vite.css.config.ts` bundles `main.css` and its `@import`s into a single
minified file at `assets/css/cpr.css`. The extension injects one `<link>` for
it in `src/main.client.ts`. `pnpm --filter @rollforge/cpr build` and `dev`
both rebuild it; `dev` also watches the sources.

## Where to look before changing a design

| Area | File(s) |
|---|---|
| Theme tokens bridge (`--cpr-*` ← `--rf-*`) | `rollforge-tokens.css` |
| Roll dialog | `rollforge-roll-dialog.css` |
| Chat cards (roll + damage applied) | `rollforge-chat.css`, `chat/chat.css`, `chat/item-card.css` |
| Actors sidebar panel | `rollforge-panel.css` |
| Character sheet host overrides | `rollforge-character-sheet.css` |
| Ledger modal | `rollforge-ledger.css`, `apps/ledger.css` |
| Mook / Container / Black ICE / Demon / Item sheet overrides | `rollforge-sheets.css` |
| Base sheet styles (actors/items) | `sheets/actor/**`, `sheets/item/item.css` |
| Token HUD (DV table) | `rollforge-dv-hud.css` |
| World settings panel | `rollforge-settings.css`, `apps/settings.css` |
| Mobile / narrow viewport rules | `rollforge-responsive.css` |
| Item browser / compendium | `apps/item-browser.css` |
| Migration dialog | `apps/migration.css` |
| Active effects | `apps/active-effects.css` |
| Dialogs (loot/lifepath) | `apps/dialog.css` |
| Mook skill picker | `apps/mook-skill-dialog.css` |
| Utility layout/text helpers | `layout/*.css`, `elements/text.css` |
| Variable fallbacks (`:root --cpr-*`) | `variables.css` |
| Fonts (`@font-face`) | `elements/fonts.css` |

`main.css` is the only import manifest; add new files there. Keep sections
small and split by component rather than growing `rollforge-*.css`.
