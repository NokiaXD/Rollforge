# Third-Party Notices

This file documents third-party open-source projects whose code or design patterns are adapted or referenced in Rollforge.

## Code / UI Adaptations

### fvtt-dice-tray (`@rollforge/dice-tray`)
- **Project:** [mclemente/fvtt-dice-tray](https://github.com/mclemente/fvtt-dice-tray) (fork of **Dice Tray** by Asacolips)
- **License:** MIT License
- **Details:** See [packages/dice-tray/THIRD_PARTY_NOTICES.md](packages/dice-tray/THIRD_PARTY_NOTICES.md) for the full license text and copyright notice.

## Architectural & Design References

Rollforge independently implements selected hardening, synchronization, and UX patterns inspired by the following open-source VTT projects. No source code from these repositories is copied into Rollforge.

### Dice So Nice! (`@rollforge/dice3d`)
- **Project:** [riccisi/foundryvtt-dice-so-nice](https://gitlab.com/riccisi/foundryvtt-dice-so-nice)
- **Referenced patterns:** 3D dice rolling presentation and physics/visual design reference for `@rollforge/dice3d`.

### Ogres VTT
- **Project:** [samcf/ogres](https://github.com/samcf/ogres) (`ogres.app`)
- **Referenced patterns:** Client/server version-skew detection, content-addressed asset deduplication, interactive on-map grid alignment, centralized keyboard shortcut registry, stable numeric suffixes for duplicate NPC tokens, and GM "pull players to view" zoom/center.
- **Notes:** See [docs/referencia-ogres.md](docs/referencia-ogres.md).

### CozyVTT
- **Project:** [CheekyChinchilla/CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) (`cozyvtt.com`)
- **Referenced patterns:** Strict positive output allowlists, active-scene isolation, live-socket role updates and session revocation, one-time initial GM setup token, `U+0000`/prototype-pollution input guards, optional structured intent acks, optimistic concurrency (`If-Match` / `expectedRev` + leaf-path rebase), retired-field migration vault, isolated canvas layer error boundaries, and architectural invariant tests.
- **Notes:** See [docs/referencia-cozyvtt.md](docs/referencia-cozyvtt.md).
