# dslyx release candidate

This private candidate has no public distribution license. The package remains marked private and UNLICENSED pending an owner decision covering the framework and generated source. Do not publish this archive.

## Dependency review

The lockfile lists esbuild 0.25.12 and its optional platform binaries, React and React DOM 19.2.3 and scheduler 0.27.0 under MIT, and TypeScript 5.9.3 under Apache-2.0. npm installs these packages separately. React powers the local preview. DSH supplies the React instance for plugin views.

The experimental field editor uses diff 9.0.0 (BSD-3-Clause) to generate patches and @deepseek-ai/schemastery 3.20.2-alpha.3 (MIT) to validate the shared config. Both are installed runtime dependencies.

The development tests use the same Schemastery version as generated projects. Standalone settings projects install @deepseek-ai/schemastery 3.20.2-alpha.3 (MIT) and all standalone projects use esbuild 0.25.12 for builds. Generated vendor modules include dslyx code. Review the licenses and notices in each installed dependency before redistributing bundles.

The development tools create-dsh-kit 0.1.4 (MIT) and playwright-core 1.66.1 (Apache-2.0) are excluded from the runtime dependency set. No browser binaries or third-party example projects are included in the archive.

Surface type tests use @deepseek-ai/dsh-client-ui-slots and @deepseek-ai/dsh-client-store 0.4.0-rc.1 with @deepseek-ai/cordis 4.3.0 as development dependencies. Generated code does not import these packages.

The strict consumer check uses @types/node 26.6.12, @types/react 19.3.4, csstype 3.2.4 and undici-types 8.9.0 (MIT, development only).

## 1.3 private evaluation scope

Generated projects contain editable templates and copies of dslyx runtime code. The private evaluation status covers both. No permission for public redistribution of either is granted by this candidate. Keep third-party licenses separate from any later decision about dslyx.

The settings starter now also installs TypeScript 5.9.3 for optional editor and CI checks. Schemastery brings in @deepseek-ai/cosmokit and @standard-schema/spec (MIT in the reviewed lockfile). Browser checks require a separate playwright-core installation and a browser. Pilot tooling and comparison projects are excluded from the npm archive.
