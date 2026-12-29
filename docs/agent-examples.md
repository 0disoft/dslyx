# Agent task examples

Use an installed candidate from a trusted archive. Run commands from a local development project with dslyx installed.

## Read a verification report

> Run `npm exec --offline -- dslyx verify ../dsh-existing --json`. Preserve the JSON document and exit code. List required stages with failures or missing evidence and include their source locations. Report skipped host checks explicitly. Leave the project unchanged.

## Review an existing plugin

> Run `npm exec --offline -- dslyx check ../dsh-existing --json`. Group confirmed errors by file and locale. List unresolved dynamic calls separately. Preview `npm exec --offline -- dslyx add ../dsh-existing --feature language --json`. Report the proposed paths and conflicts. Leave the project unchanged.

## Extend a generated settings plugin

> Create `dsh-sample` with `npm exec --offline -- dslyx create dsh-sample --template settings`. Add a numeric field named retries, default 2, range 1 to 5. Define the field and its translated label in dslyx/definition.mjs. Verify the bounds in both the host and the panel. Leave vendor files intact. Install dependencies, build and run the checker. In a disposable web profile, save 4, restart the host, verify 4, then unset the override and verify 2. Report untested steps and do not touch the user's active profile.

## Restore an earlier integration

> Compare the current changes against the last known good revision. Preserve unrelated edits and user data. Restore the prior archive and lockfile in a separate checkout, rebuild, and verify with synthetic settings. Report any schema incompatibilities before applying a downgrade to a live profile.
