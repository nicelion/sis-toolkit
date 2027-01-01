# SIS Toolkit

TypeScript libraries and tools for working with student information systems (SIS). Generate and validate OneRoster 1.2 CSV exports, test district imports, and look up SCED course codes.

- [`packages/oneroster`](packages/oneroster/README.md) is the publishable `@nicelion/oneroster` library for parsing, validation, writing, and ZIP handling.
- [`packages/oneroster-generator`](packages/oneroster-generator/README.md) generates seeded synthetic rosters with `@nicelion/oneroster-generator`.
- [`packages/oneroster-cli`](packages/oneroster-cli/README.md) is the publishable `@nicelion/oneroster-cli` package that provides the `oneroster` command.
- [`packages/sced-utils`](packages/sced-utils/README.md) is the publishable `@nicelion/sced-utils` package for SCED subject area and course title lookup.
- [`apps/web`](apps/web) is the private SvelteKit app for the local ingestion test harness. It uses both the CSV library and generator.
- [`apps/docs`](apps/docs/README.md) is the private Docusaurus app for the project's user documentation.

## Development

Use Node.js 22.17+ (on the 22.x line), 24.x, or 26.x and pnpm 9.14.4 for workspace development. The published library and CLI still support Node.js 20. From the repository root, install dependencies and run typechecking, tests, and builds through Turborepo.

```bash
pnpm install
pnpm check
```

Run an individual task with `pnpm build`, `pnpm test`, or `pnpm typecheck`. After building, run the CLI from the repository root with `node packages/oneroster-cli/dist/cli.js`.

Run `pnpm dev` to build the library and start the web app on `http://127.0.0.1:5173` and the docs site on `http://127.0.0.1:3000`. To work on the docs alone, run `pnpm --filter @nicelion/oneroster-docs dev`. See the [web app README](apps/web/README.md) for browser tests.

## Workspace environment

Copy [`.env.example`](.env.example) to `.env` in the repository root to override the local defaults. The file is optional and Git ignores it. Restart running commands after editing it.

Root scripts, including the SFTP commands, and individual app and package development, build and test scripts read this file. Existing environment variables take precedence. Turbo tracks the file for cache invalidation. When adding a setting that needs shell overrides through Turbo, include it in `globalEnv` in `turbo.json`.

The web app and SFTP commands resolve relative storage paths from `apps/web`. Keep the default paths to reuse existing districts and SFTP credentials. The browser and SFTP test suites supply their own temporary storage.

## Package tarballs

Build and pack the workspace packages from the repository root.

```bash
pnpm build
pnpm --dir packages/oneroster pack
pnpm --dir packages/oneroster-generator pack
pnpm --dir packages/oneroster-cli pack
pnpm --dir packages/sced-utils pack
```

Publish the CSV library first, then the generator, then the CLI.
