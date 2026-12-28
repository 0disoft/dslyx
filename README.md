# dslyx

A toolkit in development for multilingual settings pages in DeepSeek Harness plugins.

Stage 1 provides comparison fixtures and a browser compatibility test. No CLI or runtime has been published.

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

The negative control is expected to pass the upstream verification command. A future dslyx checker should reject it. The manual JavaScript fixture holds settings in memory. The host-only fixture records its lifecycle in the scratch directory.

[Stage 1 results](docs/baseline.ko.md) · [Roadmap](docs/roadmap.ko.md)
