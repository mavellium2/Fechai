
---
name: ai-codebase-optimization
description: Audit and simplify codebases to reduce complexity and AI token consumption while preserving existing behavior.
---

# Objective

Reduce codebase complexity, maintenance cost and AI context consumption without changing existing functionality.

# Audit

- Identify dead code and unused dependencies.
- Identify duplicated logic and redundant components.
- Detect unnecessary abstractions and wrappers.
- Identify excessive file fragmentation.
- Detect circular dependencies.
- Measure code complexity and estimated token count.

# Refactoring

- Apply KISS, DRY and YAGNI principles.
- Reduce unnecessary nesting and branching.
- Prefer direct, predictable implementations.
- Reuse existing utilities and components.
- Remove redundant comments and logs when safe.
- Simplify TypeScript types without weakening type safety.
- Preserve meaningful names and clear module boundaries.
- Avoid premature abstractions.
- Do not minify code.

# AI Context Optimization

- Search relevant symbols before reading entire files.
- Read only files required for the current task.
- Exclude generated files, caches and build artifacts.
- Avoid repeatedly reading unchanged files.
- Avoid unnecessary subagents and duplicated analysis.
- Maintain a concise AGENTS.md.
- Document entry points and important business rules.
- Load detailed documentation only when necessary.
- Keep responses and execution logs concise.

# Safety Rules

- Preserve all existing functionality.
- Preserve API contracts and database schemas.
- Preserve UI appearance and behavior.
- Preserve authentication and authorization rules.
- Preserve validation and error handling.
- Never delete code solely because it appears unused.
- Do not introduce unnecessary dependencies.
- Make small, independently verifiable changes.

# Validation

- Establish a baseline before refactoring.
- Run existing tests before and after changes.
- Run lint, type checking and build.
- Add regression tests for critical uncovered behavior.
- Report any validation that could not be performed.

# Final Report

Report only:

- Problems identified.
- Changes applied.
- Files and lines reduced.
- Estimated tokens before and after.
- Complexity before and after, when measurable.
- Validation results.
- Remaining risks.
