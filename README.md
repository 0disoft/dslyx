# dslyx

A toolkit in development for multilingual settings pages in DeepSeek Harness plugins.

Stage 2 adds a read-only translation checker to the Stage 1 fixtures. The CLI is available from this checkout. No npm release has been published.

## Check a plugin

Run from the dslyx checkout with Node 26.

```sh
npm ci --ignore-scripts
npm run check -- /path/to/plugin
node bin/dslyx.mjs check /path/to/plugin --json
```

The package binary is named `dslyx`. The target defaults to the current directory. The checker parses source and JSON without executing the plugin. Exit codes are 0 for no confirmed errors (warnings possible), 1 for translation errors and 2 for invalid input or execution failure. Use the direct Node command for clean JSON in CI.

[Checker inputs, configuration, limitations and evidence (Korean)](docs/check.ko.md)

## Reproduce the baseline

Use Linux, Node 26, npm 12 and Google Chrome. Commands assume a fresh checkout and access to the npm registry. The CLI installations below stay in a separate directory.

```sh
npm ci --ignore-scripts
npm test
hosts=$(mktemp -d "$HOME/dslyx-hosts-XXXXXX")
npm install --prefix "$hosts/alpha" --ignore-scripts @deepseek-ai/dsh@0.4.0-alpha.1
npm install --prefix "$hosts/rc" --ignore-scripts @deepseek-ai/dsh@0.4.0-rc.1
npm run baseline -- "$hosts/alpha/node_modules/.bin/dsh" "$hosts/rc/node_modules/.bin/dsh"
```

You can also pass an existing CLI path such as `"$(command -v dsh)"`. Use only trusted executables. The runner creates temporary profiles under a fresh home directory, starts loopback web servers, opens headless Chrome and removes the profiles on completion. The two CLI installations remain available for subsequent runs.

The negative control is expected to pass the upstream verification command. The checker rejects it in the generated-project integration test. The manual JavaScript fixture holds settings in memory. The host-only fixture records its lifecycle in the scratch directory.

[Stage 1 results](docs/baseline.ko.md) · [Roadmap](docs/roadmap.ko.md)
