# ADR-010: GOAP plan and nested agent swarm with a written contract

## Status
Accepted

## Date
2026-12-25

## Context
The build has many separable streams (core, art, audio, levels, ADRs, shell) and must finish on a machine with 2 CPU cores.

## Decision
Plan with GOAP (ruflo `goal-plan` skill). A lead directs a depth-2 nested agent tree with disjoint file ownership and a written contract (`docs/CONTRACT.md`). Coordination is recorded with ruflo-ai-team and the ruflo CLI, which stand in for the unconnected ruflo-core MCP hooks. Game process follows the `threejs-game-director` skill found via `npx skills`. Heavy jobs (cargo, headless Chrome) are short and staggered.

## Alternatives considered
- Single agent doing everything: lost because independent streams would be serialized.
- Unstructured swarm without ownership or contract: lost because shared files would collide and APIs would drift.

## Consequences
Good:
- Parallel progress with few merge conflicts.
- Decisions and ownership are written down.

Bad:
- The contract must be right early; changes route through the lead.
- Two cores limit real parallelism (risk R7).
- The tree is larger than the director skill's usual lead plus two workers, so integration load on the lead is higher.
- Coordination records show state, not quality.

## Verification
V-010 `process-record`: the ruflo-ai-team run and ruflo CLI `goap-plans` entries exist, agent reports follow the contract's format, and each agent's changes stay inside its owned paths.

Evidence: see the amendment below and the replan log in `docs/GOAL_PLAN.md`.

## Related ADRs
ADR-007, ADR-008

## Amendment (2026-12-25, after the build)
What actually happened differs from the decision in three ways, recorded here rather than rewritten above.
- Depth-2 nesting was not available: sub-agents in this environment have no tool to spawn agents. The coordinator
  reported that and the lead spawned the leaves itself, so the tree was flat (lead plus up to six workers).
- The plugin agent types `ruflo-agent:nested-coordinator`, `ruflo-agent:nested-leaf`, `ruflo-adr:adr-architect` and
  `ruflo-ai-team:verifier` failed to load; `ruflo-core:coder`, `ruflo-core:reviewer` and `general-purpose` were used.
- The art direction changed twice mid-build (reference paintings, then sprites). The contract in `docs/CONTRACT.md`
  held: the sprite art replaced the 3D art behind the same six functions without touching the simulation.
