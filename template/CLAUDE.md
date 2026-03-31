# mcp-server

MCP (Model Context Protocol) server deployed as an AWS Lambda behind API Gateway HTTP API v2 with OAuth2 authentication via hereya. Includes PostgreSQL database (Aurora Serverless v2), S3 file storage, and an interactive MCP App UI widget.

## Deployment

To deploy to the staging workspace:

`npm install`

Commit everything and push. Nothing should be unstaged or unpushed or uncommitted.

```bash
npm run build
hereya deploy -w {{deployWorkspace}}
```

This builds the project and runs `hereya deploy` targeting the `{{deployWorkspace}}` workspace.

After each successful deployment, tell the user to add the MCP server as a connector in Claude Desktop using the URL `https://<customDomain>/mcp` (use the actual `customDomain` value from `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml`) and then connect (oauth through hereya account). The user is probably not technical, so no technical mumbo jumbo. If this is an update to an existing deployment, tell them to disconnect and reconnect the connector.

## Quick commands

```bash
npm run build        # Bundle UI (Vite) + handler (esbuild)
npm run typecheck    # TypeScript type checking (no emit)
npm run inspect      # Launch MCP Inspector
```

## Architecture

### Request flow

```
Client -> API Gateway -> Lambda Authorizer (JWT/RS256) -> Lambda Handler -> MCP SDK -> Tool
                            | (reject)
                     401 Unauthorized
```

The handler is **auth-agnostic**. The Lambda authorizer handles all auth; only authenticated requests reach the handler. The handler extracts `userId`, `orgId`, `orgRole` from the authorizer context and passes them as `authInfo` to MCP tools.

### Infrastructure packages

| Package | Purpose |
|---------|---------|
| `hereya/aws-mcp-app-lambda` | Lambda + API Gateway + custom domain + OAuth authorizer |
| `hereya/aws-postgres-serverless` | Aurora Serverless v2 with Data API (creates DB + user per app) |
| `hereya/aws-file-storage` | Scoped S3 access (prefix-isolated per app) |

### Environment variables (injected by hereya packages)

| Variable | Source | Description |
|----------|--------|-------------|
| `clusterArn` | aws-postgres-serverless | Aurora cluster ARN |
| `secretArn` | aws-postgres-serverless | DB credentials secret ARN |
| `databaseName` | aws-postgres-serverless | PostgreSQL database name |
| `bucketName` | aws-file-storage | S3 bucket name |
| `s3Prefix` | aws-file-storage | Scoped S3 key prefix |
| `awsRegion` | aws-mcp-app-lambda | AWS region |
| `OAUTH_SERVER_URL` | hereyaconfig | OAuth server URL |
| `BOUND_ORG_ID` | hereyaconfig | Organization ID for access control |
| `SECRET_KEYS` | aws-mcp-app-lambda | Comma-separated env vars to resolve from Secrets Manager |

## Source files

```
src/
├── handler.ts           # Lambda entry point
├── server.ts            # MCP server factory
├── secrets.ts           # Resolves SECRET_KEYS from AWS Secrets Manager
├── dev-server.ts        # Local dev server with OAuth simulation
├── db.ts                # Aurora Data API wrapper (sql, initDb)
├── storage.ts           # S3 presigned URL helpers
├── tools/
│   └── index.ts         # Tool registration (8 todo tools + UI resource)
└── app/
    └── todo-detail.ts   # MCP App UI widget (interactive todo detail)
```

## Adding a new tool

1. Create `src/tools/my-tool.ts`:

```typescript
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerMyTool(server: McpServer) {
  server.registerTool(
    "my-tool",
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
      return {
        content: [{ type: "text", text: `Result: ${param}` }],
      };
    },
  );
}
```

2. Register in `src/tools/index.ts`:

```typescript
import { registerMyTool } from "./my-tool.js";
// in registerTools():
registerMyTool(server);
```

## Adding a tool with UI widget

Use `registerAppTool` from `@modelcontextprotocol/ext-apps/server`:

```typescript
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";

registerAppTool(server, "my-tool", {
  title: "My Tool",
  inputSchema: { id: z.number() },
  _meta: { ui: { resourceUri: RESOURCE_URI } },
}, async ({ id }) => {
  return {
    content: [{ type: "text", text: "..." }],
    structuredContent: { myData },  // received by widget via ontoolresult
  };
});
```

The widget receives data via `app.ontoolresult` and can call tools back via `app.callServerTool()`.

## Build

- **UI**: Vite + vite-plugin-singlefile bundles `todo-detail.html` into a single HTML file in `dist/`
- **Server**: esbuild bundles `src/handler.ts` into `dist/handler.js` (CJS, Node 22)
- Both files are deployed together to Lambda via `hereya/aws-mcp-app-lambda`
