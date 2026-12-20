import type { Config } from "@docusaurus/types";
import type { Options, ThemeConfig } from "@docusaurus/preset-classic";

const config: Config = {
  title: "SIS Toolkit",
  tagline: "TypeScript tools for OneRoster and SCED",
  url: "http://127.0.0.1:3000",
  baseUrl: "/",
  onBrokenLinks: "throw",
  markdown: {
    hooks: { onBrokenMarkdownLinks: "throw" },
  },
  presets: [
    [
      "classic",
      {
        docs: {
          path: "../..",
          include: [
            "apps/*/docs/**/*.{md,mdx}",
            "packages/*/docs/**/*.{md,mdx}",
          ],
          routeBasePath: "/",
          sidebarPath: "./sidebars.ts",
        },
        blog: false,
        pages: false,
      } satisfies Options,
    ],
  ],
  themeConfig: {
    navbar: {
      title: "SIS Toolkit",
      items: [
        {
          href: "https://github.com/nicelion/oneroster-ts",
          label: "GitHub",
          position: "right",
        },
      ],
    },
  } satisfies ThemeConfig,
};

export default config;
