#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// ─── Constants ───────────────────────────────────────────────────────────

const GITHUB_RAW_BASE =
  "https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4";
const REGISTRY_URL = `${GITHUB_RAW_BASE}/registry.json`;
const BLOCKS_URL = `${GITHUB_RAW_BASE}/registry/__blocks__.json`;

// ─── Types ───────────────────────────────────────────────────────────────

interface RegistryFile {
  path: string;
  type: string;
}

interface RegistryItem {
  name: string;
  type: string;
  dependencies?: string[];
  devDependencies?: string[];
  registryDependencies?: string[];
  files?: RegistryFile[];
  tailwind?: Record<string, unknown>;
  cssVars?: Record<string, Record<string, string>>;
}

interface RegistryData {
  name: string;
  homepage: string;
  items: RegistryItem[];
}

interface BlockItem {
  name: string;
  description?: string;
  categories?: string[];
}

// ─── Global cache ────────────────────────────────────────────────────────

let registry: RegistryData | null = null;
let blocks: BlockItem[] | null = null;

// ─── Fetchers ────────────────────────────────────────────────────────────

async function fetchJSON<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.text();
}

async function getRegistry(): Promise<RegistryData> {
  if (!registry) {
    registry = await fetchJSON<RegistryData>(REGISTRY_URL);
  }
  return registry;
}

async function getBlocks(): Promise<BlockItem[]> {
  if (!blocks) {
    blocks = await fetchJSON<BlockItem[]>(BLOCKS_URL);
  }
  return blocks;
}

// ─── Component helpers ───────────────────────────────────────────────────

async function findComponent(name: string): Promise<RegistryItem | undefined> {
  const reg = await getRegistry();
  return reg.items.find(
    (item) => item.name.toLowerCase() === name.toLowerCase()
  );
}

async function getUIComponents(): Promise<RegistryItem[]> {
  const reg = await getRegistry();
  return reg.items.filter((item) => item.type === "registry:ui");
}

async function getHooks(): Promise<RegistryItem[]> {
  const reg = await getRegistry();
  return reg.items.filter((item) => item.type === "registry:hook");
}

async function getLibs(): Promise<RegistryItem[]> {
  const reg = await getRegistry();
  return reg.items.filter((item) => item.type === "registry:lib");
}

// Maps a component name to possible documentation paths
async function resolveDocPath(name: string): Promise<string | null> {
  // Try base components first
  const baseUrl = `${GITHUB_RAW_BASE}/content/docs/components/base/${name}.mdx`;
  try {
    const res = await fetch(baseUrl);
    if (res.ok) return baseUrl;
  } catch {
    // ignore
  }
  // Try radix components
  const radixUrl = `${GITHUB_RAW_BASE}/content/docs/components/radix/${name}.mdx`;
  try {
    const res = await fetch(radixUrl);
    if (res.ok) return radixUrl;
  } catch {
    // ignore
  }
  return null;
}

// ─── Server setup ────────────────────────────────────────────────────────

const server = new Server(
  {
    name: "mcp-shadcn",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// ─── Tool definitions ────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "shadcn_list_components",
      description:
        "List all available shadcn/ui components. Returns component names, types, dependencies, and descriptions. Use this to discover what components are available.",
      inputSchema: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["ui", "hook", "lib", "all"],
            description:
              "Filter by component type. 'ui' for UI components (default), 'hook' for React hooks, 'lib' for utility libraries, 'all' for everything.",
          },
        },
      },
    },
    {
      name: "shadcn_get_component",
      description:
        "Get the complete source code and metadata for a specific shadcn/ui component. Returns the TypeScript source code, npm dependencies, and shadcn registry dependencies.",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "The component name (e.g., 'button', 'dialog', 'accordion', 'form'). Use shadcn_list_components to see all available names.",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "shadcn_search_components",
      description:
        "Search for shadcn/ui components by name or keyword. Returns matching component names and their types.",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Search keyword to match against component names (e.g., 'dialog', 'form', 'table').",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "shadcn_get_docs",
      description:
        "Get the documentation for a shadcn/ui component or topic. Returns MDX documentation content showing usage examples, API reference, and installation instructions.",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "The component or topic name (e.g., 'accordion', 'button', 'dialog', 'form', 'installation', 'charts').",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "shadcn_list_blocks",
      description:
        "List all available shadcn/ui block examples. Blocks are pre-built page sections like login forms, dashboards, sidebars, etc. Includes descriptions and categories.",
      inputSchema: {
        type: "object",
        properties: {
          category: {
            type: "string",
            description:
              "Optional filter by category (e.g., 'authentication', 'login', 'signup', 'dashboard', 'sidebar'). Omit to see all blocks.",
          },
        },
      },
    },
    {
      name: "shadcn_get_installation",
      description:
        "Get installation and setup instructions for shadcn/ui. Returns step-by-step guides for different frameworks (Next.js, Vite, Astro, Remix, etc.).",
      inputSchema: {
        type: "object",
        properties: {
          framework: {
            type: "string",
            enum: ["next", "vite", "astro", "remix", "gatsby", "laravel", "manual", "tanstack", "react-router", "tanstack-router"],
            description:
              "The framework to get installation instructions for. Default is 'next'. Use 'manual' for manual setup.",
          },
        },
      },
    },
  ],
}));

// ─── Tool handlers ───────────────────────────────────────────────────────

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    // ── list_components ──────────────────────────────────────────────
    case "shadcn_list_components": {
      const type = (args as Record<string, string> | undefined)?.type ?? "ui";
      let items: RegistryItem[];

      switch (type) {
        case "ui":
          items = await getUIComponents();
          break;
        case "hook":
          items = await getHooks();
          break;
        case "lib":
          items = await getLibs();
          break;
        case "all":
        default:
          items = (await getRegistry()).items.filter(
            (item) =>
              item.type !== "registry:style" &&
              item.name !== "index" &&
              item.name !== "style"
          );
      }

      const lines = items.map((item) => {
        const deps = item.dependencies?.length
          ? ` | npm deps: ${item.dependencies.join(", ")}`
          : "";
        const regDeps = item.registryDependencies?.length
          ? ` | shadcn deps: ${item.registryDependencies.join(", ")}`
          : "";
        return `- **${item.name}** (${item.type.replace("registry:", "")})${deps}${regDeps}`;
      });

      const byType: Record<string, RegistryItem[]> = {};
      for (const item of items) {
        const t = item.type.replace("registry:", "");
        if (!byType[t]) byType[t] = [];
        byType[t].push(item);
      }

      let text = `# shadcn/ui Components\n\n`;
      text += `Total: **${items.length}** items\n\n`;

      for (const [t, its] of Object.entries(byType)) {
        text += `## ${t.toUpperCase()} (${its.length})\n\n`;
        text += its.map((i) => `- \`${i.name}\``).join("\n");
        text += "\n\n";
      }

      return { content: [{ type: "text", text }] };
    }

    // ── get_component ────────────────────────────────────────────────
    case "shadcn_get_component": {
      const compName = (args as Record<string, string>)?.name;
      if (!compName) {
        return {
          content: [
            { type: "text", text: "Error: 'name' parameter is required." },
          ],
          isError: true,
        };
      }

      const comp = await findComponent(compName);
      if (!comp) {
        return {
          content: [
            {
              type: "text",
              text: `Component '${compName}' not found. Use shadcn_list_components to see available components.`,
            },
          ],
          isError: true,
        };
      }

      // Fetch source code for each file
      const fileContents: string[] = [];
      if (comp.files) {
        for (const file of comp.files) {
          const url = `${GITHUB_RAW_BASE}/${file.path}`;
          try {
            const code = await fetchText(url);
            fileContents.push(`### ${file.path}\n\n\`\`\`tsx\n${code}\n\`\`\``);
          } catch {
            fileContents.push(
              `### ${file.path}\n\n*Failed to fetch source code.*`
            );
          }
        }
      }

      let text = `# ${comp.name}\n\n`;
      text += `**Type:** ${comp.type.replace("registry:", "")}\n\n`;

      if (comp.dependencies?.length) {
        text += `**npm Dependencies:** ${comp.dependencies.join(", ")}\n\n`;
      }
      if (comp.devDependencies?.length) {
        text += `**Dev Dependencies:** ${comp.devDependencies.join(", ")}\n\n`;
      }
      if (comp.registryDependencies?.length) {
        text += `**shadcn Dependencies:** ${comp.registryDependencies.join(", ")}\n\n`;
      }
      if (comp.cssVars && Object.keys(comp.cssVars).length > 0) {
        text += `**CSS Variables:** Yes (light/dark)\n\n`;
      }
      if (comp.tailwind) {
        text += `**Tailwind Config:** Custom configuration required\n\n`;
      }

      if (fileContents.length > 0) {
        text += `---\n\n## Source Code\n\n${fileContents.join("\n\n")}\n`;
      }

      return { content: [{ type: "text", text }] };
    }

    // ── search_components ────────────────────────────────────────────
    case "shadcn_search_components": {
      const query = ((args as Record<string, string>)?.query ?? "")
        .toLowerCase()
        .trim();
      if (!query) {
        return {
          content: [
            {
              type: "text",
              text: "Error: 'query' parameter is required.",
            },
          ],
          isError: true,
        };
      }

      const reg = await getRegistry();
      const results = reg.items.filter((item) =>
        item.name.toLowerCase().includes(query)
      );

      if (results.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No components found matching '${query}'. Try a different keyword.`,
            },
          ],
        };
      }

      let text = `# Search: "${query}"\n\n`;
      text += `Found **${results.length}** results:\n\n`;

      for (const item of results) {
        text += `- **${item.name}** (${item.type.replace("registry:", "")})\n`;
        if (item.dependencies?.length) {
          text += `  npm: ${item.dependencies.join(", ")}\n`;
        }
        if (item.registryDependencies?.length) {
          text += `  shadcn deps: ${item.registryDependencies.join(", ")}\n`;
        }
        text += `\n`;
      }

      return { content: [{ type: "text", text }] };
    }

    // ── get_docs ─────────────────────────────────────────────────────
    case "shadcn_get_docs": {
      const docName = (args as Record<string, string>)?.name;
      if (!docName) {
        return {
          content: [
            { type: "text", text: "Error: 'name' parameter is required." },
          ],
          isError: true,
        };
      }

      const docUrl = await resolveDocPath(docName);

      if (!docUrl) {
        // Try installation
        const instUrl = `${GITHUB_RAW_BASE}/content/docs/installation/${docName}.mdx`;
        try {
          const res = await fetch(instUrl);
          if (res.ok) {
            const content = await res.text();
            return {
              content: [
                {
                  type: "text",
                  text: `# Documentation: ${docName}\n\n${content}`,
                },
              ],
            };
          }
        } catch {
          // ignore
        }

        return {
          content: [
            {
              type: "text",
              text: `Documentation not found for '${docName}'. Check available components with shadcn_list_components. Available installation guides: next, vite, astro, remix, gatsby, laravel, manual, tanstack, react-router, tanstack-router.`,
            },
          ],
          isError: true,
        };
      }

      const content = await fetchText(docUrl);
      return {
        content: [
          {
            type: "text",
            text: `# Documentation: ${docName}\n\n${content}`,
          },
        ],
      };
    }

    // ── list_blocks ──────────────────────────────────────────────────
    case "shadcn_list_blocks": {
      const categoryFilter = (
        (args as Record<string, string> | undefined)?.category ?? ""
      )
        .toLowerCase()
        .trim();

      const bl = await getBlocks();
      let filtered = bl;

      if (categoryFilter) {
        filtered = bl.filter(
          (b) =>
            b.categories?.some((c) => c.toLowerCase() === categoryFilter) ??
            false
        );
      }

      // Group by category
      const byCat: Record<string, BlockItem[]> = {};
      for (const block of filtered) {
        const cats = block.categories ?? ["uncategorized"];
        for (const cat of cats) {
          if (!byCat[cat]) byCat[cat] = [];
          byCat[cat].push(block);
        }
      }

      let text = `# shadcn/ui Blocks\n\n`;
      text += `Total: **${filtered.length}** blocks\n\n`;

      for (const [cat, items] of Object.entries(byCat)) {
        text += `## ${cat}\n\n`;
        for (const item of items) {
          if (item.description) {
            text += `- **${item.name}**: ${item.description}\n`;
          } else {
            text += `- **${item.name}**\n`;
          }
        }
        text += `\n`;
      }

      return { content: [{ type: "text", text }] };
    }

    // ── get_installation ─────────────────────────────────────────────
    case "shadcn_get_installation": {
      const framework =
        (args as Record<string, string> | undefined)?.framework ?? "next";
      const instUrl = `${GITHUB_RAW_BASE}/content/docs/installation/${framework}.mdx`;

      try {
        const content = await fetchText(instUrl);
        return {
          content: [
            {
              type: "text",
              text: `# Installation Guide: ${framework}\n\n${content}`,
            },
          ],
        };
      } catch {
        return {
          content: [
            {
              type: "text",
              text: `Installation guide not found for framework '${framework}'. Available: next, vite, astro, remix, gatsby, laravel, manual, tanstack, react-router, tanstack-router.`,
            },
          ],
          isError: true,
        };
      }
    }

    default:
      return {
        content: [
          {
            type: "text",
            text: `Unknown tool: ${name}`,
          },
        ],
        isError: true,
      };
  }
});

// ─── Main ────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("shadcn/ui MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
