# dslyx distribution notices

The [MIT License](LICENSE) applies to dslyx, including the CLI, Playground, templates and dslyx code copied into generated projects. Retain the copyright and permission notice when redistributing substantial portions. Generated vendor JavaScript carries the notice in a legal comment. When using a bundler that strips comments, include the license with the distributed files. For projects generated before this change, include the license separately.

This grant covers the dslyx portions only. Your own additions and data remain yours. Third-party components retain their respective terms.

## Dependency review

The lockfile lists esbuild 0.25.12 and its optional platform binaries, React and React DOM 19.2.3 and scheduler 0.27.0 under MIT, and TypeScript 5.9.3 under Apache-2.0. npm installs these packages separately. React powers the local preview. DSH supplies the React instance for plugin views.

The experimental field editor uses diff 9.0.0 (BSD-3-Clause) to generate patches and @deepseek-ai/schemastery 3.20.2-alpha.3 (MIT) to validate the shared config. Both are installed runtime dependencies.

The development tests use the same Schemastery version as generated projects. Standalone settings projects install @deepseek-ai/schemastery 3.20.2-alpha.3 (MIT) and all standalone projects use esbuild 0.25.12 for builds. Generated vendor modules include dslyx code. Review the licenses and notices in each installed dependency before redistributing bundles.

The development tools create-dsh-kit 0.1.4 (MIT) and playwright-core 1.66.1 (Apache-2.0) are excluded from the runtime dependency set. No browser binaries or third-party example projects are included in the archive.

Surface type tests use @deepseek-ai/dsh-client-ui-slots and @deepseek-ai/dsh-client-store 0.4.0-rc.1 with @deepseek-ai/cordis 4.3.0 as development dependencies. Generated code does not import these packages.

The strict consumer check uses @types/node 26.6.12, @types/react 19.3.4, csstype 3.2.4 and undici-types 8.9.0 (MIT, development only).

The settings starter now also installs TypeScript 5.9.3 for optional editor and CI checks. Schemastery brings in @deepseek-ai/cosmokit and @standard-schema/spec (MIT in the reviewed lockfile). Browser checks require a separate playwright-core installation and a browser. Pilot tooling and comparison projects are excluded from the npm archive.
