## Goal
Build a standalone KubeJS offline runner repo with:
- CLI (select/install_dump_script/extract_dump/check/watch).
- Express backend + Vite/React/Ariakit frontend.
- Client-side search over dump data (items, tags, recipes with inputs/outputs, blocks, fluids, recipe types).
- Persistent settings + log state tracking.

## Plan
1) Migrate backend runner code from old repo into new package structure.
2) Implement settings/state + CLI + dump/log handling.
3) Build Express API + file watchers to feed UI.
4) Build Vite UI with match-sorter search and error display.
5) Run basic build/typecheck and note next steps.

## Progress
- Migrated backend runner code into `server/kubejs_offline_runner`.
- Added backend scaffolding (settings/state/log parsing/actions/server/cli) and dump script template.
- Added frontend UI with search + errors panel and wired API polling.
