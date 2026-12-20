# SIS Toolkit documentation site

From the workspace root, install the workspace dependencies with `pnpm install`, then run:

```sh
pnpm --filter @nicelion/oneroster-docs dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Package API references

Starting or building the site runs TypeDoc against the public entry points of the CSV library and synthetic roster generator. Each package owns its guide and generated reference. TypeDoc replaces the [CSV library reference](../../packages/oneroster/docs/api/index.md) and [generator reference](../../packages/oneroster-generator/docs/api/index.md) on each run. Keep hand-written guides outside each package’s `docs/api/` directory.

Edit the JSDoc on the source declarations, then regenerate the pages from the workspace root with `pnpm --filter @nicelion/oneroster-docs docs:api`. Run this again after source changes while the dev server is running. Commit the generated Markdown with the source changes. The CSV library reference uses the Node signature and explains the browser difference on `createOneRoster`. Keep both entry points in sync.

## Writing guides

Write each guide in the `docs/` folder of the app or package it covers. Docusaurus reads Markdown and MDX from `apps/*/docs/` and `packages/*/docs/`. The site overview lives in `apps/docs/docs/index.md`.

The site uses one sidebar. For a new app or package, add its directory to `sidebars.ts`. Its `docs/index.md` serves as its section's landing page, and `sidebar_position` orders the other pages within that section. Use `slug` in a page's front matter to give it a stable public URL.

To build and preview the static site, run:

```sh
pnpm --filter @nicelion/oneroster-docs build
pnpm --filter @nicelion/oneroster-docs preview
```

The build writes to `apps/docs/dist/` and fails on broken internal links. The root `pnpm check` also runs the docs typecheck and build. Turbo includes files under each app and package's `docs/` folder in the docs build cache key. Before publishing, set `url` and `baseUrl` in `docusaurus.config.ts` to match the deployed site.
