# MCP Server

Full-stack MCP (Model Context Protocol) server deployed as an AWS Lambda behind API Gateway HTTP API v2 with OAuth2 authentication via Hereya. Includes PostgreSQL database (Aurora Serverless v2 with Data API), S3 file storage with presigned URLs, database migrations, and an interactive MCP App UI widget.

This is a working **todo app** you can extend — it comes with 8 tools, a database, file uploads, and an interactive widget out of the box.

## Deployment

To deploy to the staging workspace:

```bash
npm install
npm run build
```

Commit and push everything. Nothing should be unstaged, unpushed, or uncommitted.

```bash
hereya deploy -w {{deployWorkspace}}
```

After each successful deployment, tell the user to add the MCP server as a connector in Claude Desktop using the URL `https://<customDomain>/mcp` (use the actual `customDomain` value from `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml`) and then connect (OAuth through Hereya account). If this is an update to an existing deployment, tell them to disconnect and reconnect the connector.

## Quick commands

```bash
npm run build        # Bundle UI (Vite) + handler (esbuild) + copy migrations
npm run typecheck    # TypeScript type checking (no emit)
```

## Architecture

### Request flow

```
Client -> API Gateway -> Lambda Authorizer (JWT/RS256) -> Lambda Handler -> MCP SDK -> Tool
                            | (reject)
                     401 Unauthorized
```

The handler is **auth-agnostic** — it never checks authentication. The Lambda authorizer handles all auth; only authenticated requests reach the handler. The handler extracts `userId`, `orgId`, `orgRole` from the authorizer context and passes them as `authInfo` to MCP tools.

### Infrastructure packages

| Package | Version | Purpose |
|---------|---------|---------|
| `hereya/aws-mcp-app-lambda` | 0.1.3 | Lambda + API Gateway + custom domain + OAuth authorizer |
| `hereya/aws-postgres-serverless` | 0.1.6 | Aurora Serverless v2 with Data API (isolated DB + user per app) |
| `hereya/aws-file-storage` | 0.1.1 | Scoped S3 access (prefix-isolated per app) |

### Environment variables (injected by Hereya packages)

| Variable | Source | Description |
|----------|--------|-------------|
| `clusterArn` | aws-postgres-serverless | Aurora cluster ARN |
| `secretArn` | aws-postgres-serverless | DB credentials (Secrets Manager ARN via SSM) |
| `databaseName` | aws-postgres-serverless | PostgreSQL database name |
| `bucketName` | aws-file-storage | S3 bucket name |
| `s3Prefix` | aws-file-storage | Scoped S3 key prefix (app-isolated) |
| `awsRegion` | aws-mcp-app-lambda | AWS region |
| `OAUTH_SERVER_URL` | hereyaconfig | OAuth server URL |
| `BOUND_ORG_ID` | hereyaconfig | Organization ID for access control |
| `SECRET_KEYS` | aws-mcp-app-lambda | Comma-separated env var names to resolve from Secrets Manager |

## Source files

```
src/
├── handler.ts           # Lambda entry point — creates MCP server + transport, extracts authInfo
├── server.ts            # MCP server factory — creates McpServer, registers tools
├── secrets.ts           # Resolves SECRET_KEYS env vars from AWS Secrets Manager at startup
├── db.ts                # Aurora Data API wrapper — sql() helper + migration runner
├── storage.ts           # S3 presigned URL helpers — upload, download, delete
├── tools/
│   └── index.ts         # Tool registration — 8 todo tools + MCP App UI resource
├── app/
│   └── todo-detail.ts   # MCP App UI widget — interactive todo detail with toggle + download
└── migrations/
    └── 001_create_todos.sql   # Initial schema
```

## Database

### Aurora Data API

All database access goes through the RDS Data API — no connection pools, no VPC, no pg drivers. The `sql()` helper in `src/db.ts` wraps `ExecuteStatement`:

```typescript
import { sql } from "../db.js";

// Parameterized query (Aurora Data API format)
const result = await sql(
  `SELECT id, title FROM todos WHERE done = :done`,
  [{ name: "done", value: { booleanValue: false } }]
);

// Access results
for (const row of result.records ?? []) {
  const id = row[0].longValue;
  const title = row[1].stringValue;
}
```

**Parameter types**: `stringValue`, `longValue`, `booleanValue`, `doubleValue`, `isNull`.

### Migrations

Schema changes are managed via numbered SQL files in `src/migrations/`. On first tool call, `ensureDb()` runs `runMigrations()` which:

1. Creates `schema_migrations` table (if not exists)
2. Reads all `NNN_*.sql` files from `src/migrations/`
3. Skips already-applied versions
4. Applies pending migrations in order
5. Records each applied version in `schema_migrations`

**To add a new migration:**

```bash
# Create a new file with the next number
cat > src/migrations/002_add_priority.sql << 'SQL'
ALTER TABLE todos ADD COLUMN priority INTEGER DEFAULT 0;
CREATE INDEX idx_todos_priority ON todos (priority);
SQL
```

Migrations run automatically on the next deployment. Aurora Data API executes one statement at a time, so multi-statement files are split on `;`.

**Important**: Migrations are copied to `dist/migrations/` during build. Always run `npm run build` before deploying.

## Tools

### Existing tools

| Tool | Description | Has UI |
|------|-------------|--------|
| `add_todo` | Create a new todo | No |
| `list_todos` | List all todos (filterable) | No |
| `complete_todo` | Toggle todo done/pending | Yes |
| `delete_todo` | Delete todo + S3 attachment | No |
| `get_upload_url` | Get presigned S3 PUT URL | No |
| `attach_file` | Link S3 key to a todo | No |
| `get_attachment` | Get presigned S3 GET URL | No |
| `get_todo` | Get single todo with widget | Yes |

### Adding a new tool

1. Create `src/tools/my-tool.ts`:

```typescript
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sql } from "../db.js";

export function registerMyTool(server: McpServer) {
  server.registerTool(
    "my_tool",
    {
      title: "My Tool",
      description: "What this tool does",
      inputSchema: {
        param: z.string().describe("Parameter description"),
      },
    },
    async ({ param }, { authInfo }) => {
      const userId =
        (authInfo?.extra as Record<string, unknown>)?.userId ?? "anonymous";

      // Use the database
      const result = await sql(
        `SELECT * FROM my_table WHERE user_id = :uid`,
        [{ name: "uid", value: { stringValue: String(userId) } }]
      );

      return {
        content: [{ type: "text", text: `Result: ${JSON.stringify(result.records)}` }],
      };
    },
  );
}
```

2. Register in `src/tools/index.ts`:

```typescript
import { registerMyTool } from "./my-tool.js";
// inside registerTools():
registerMyTool(server);
```

### Adding a tool with MCP App UI

Use `registerAppTool` from `@modelcontextprotocol/ext-apps/server` for tools that render a widget:

```typescript
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";

registerAppTool(server, "my_tool", {
  title: "My Tool",
  inputSchema: { id: z.number() },
  _meta: { ui: { resourceUri: RESOURCE_URI } },
}, async ({ id }) => {
  const data = { /* ... fetch data ... */ };
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: { myData: data },  // received by widget via app.ontoolresult
  };
});
```

Key points:
- Use `registerAppTool` (not `server.registerTool`) — it normalizes UI metadata
- Use `registerAppResource` with `RESOURCE_MIME_TYPE` (`text/html;profile=mcp-app`) — not raw `text/html`
- Return `structuredContent` — the widget receives it via `app.ontoolresult`
- Widget calls server tools via `app.callServerTool({ name, arguments })`
- Widget opens links via `app.openLink({ url })` (sandboxed iframe blocks `<a href>`)

## MCP App UI Widget

The widget in `src/app/todo-detail.ts` is bundled by Vite into a single HTML file (`dist/todo-detail.html`) using `vite-plugin-singlefile`. It is served as a resource at `ui://widget/todo-detail.html`.

### Widget lifecycle

1. `app.connect()` — establishes handshake with host
2. `app.onhostcontextchanged` — receives theme, fonts, style variables
3. `app.ontoolresult` — receives `structuredContent` from tool results
4. `app.callServerTool()` — calls MCP tools from the widget
5. `app.openLink()` — opens URLs (downloads, external links)

### Modifying the widget

Edit `src/app/todo-detail.ts` and the entry point `todo-detail.html`. The widget uses vanilla DOM (no framework). After changes, `npm run build` rebuilds it.

To add a new widget, create a new `.html` entry + `.ts` file and update `vite.config.ts` to build it.

## S3 File Storage

Files are stored in S3 under a prefix scoped to this app. The `storage.ts` module provides:

- `getUploadUrl(todoId, filename, contentType)` — presigned PUT URL (1hr expiry)
- `getDownloadUrl(key)` — presigned GET URL (1hr expiry)
- `deleteFile(key)` — deletes from S3

File keys follow the pattern: `{s3Prefix}/{todoId}/{filename}`.

## Auth context in tools

Tools receive auth info via the second parameter's `authInfo.extra`:

```typescript
async ({ input }, { authInfo }) => {
  const extra = authInfo?.extra as Record<string, unknown>;
  const userId = extra?.userId;   // User's ID
  const orgId = extra?.orgId;     // Organization ID
  const orgRole = extra?.orgRole; // Role in org (e.g., "OWNER")
};
```

## Build

- **UI**: Vite + `vite-plugin-singlefile` bundles `todo-detail.html` into a single inlined HTML file in `dist/`
- **Server**: esbuild bundles `src/handler.ts` into `dist/handler.js` (CJS, Node 22, all deps included)
- **Migrations**: SQL files are copied from `src/migrations/` to `dist/migrations/`
- Both `dist/handler.js` and `dist/todo-detail.html` are deployed together to Lambda via `hereya/aws-mcp-app-lambda` (it deploys the entire `dist/` directory)

## Configuration

- `hereya.yaml` — infrastructure packages and versions
- `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml` — custom domain, OAuth URL, org ID (per profile)
- `hereyaconfig/hereyavars/hereya--aws-postgres-serverless.yaml` — auto-delete flag (per profile)

## Key technical details

- MCP transport: `WebStandardStreamableHTTPServerTransport` with `enableJsonResponse: true` (no SSE)
- Lambda creates a new MCP server + transport per request (stateless)
- Database migrations run lazily on first tool call (not at handler startup)
- S3 access is prefix-scoped — the app cannot read/write other apps' files
- Database is user-scoped — the app has its own PostgreSQL database and user
