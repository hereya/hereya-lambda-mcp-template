# hereya/lambda-mcp-template

Hereya template package that scaffolds a **full-stack MCP server** with PostgreSQL, S3 file storage, database migrations, and an interactive MCP App UI widget.

When provisioned, this package creates an AWS CodeCommit repository pre-populated with a working todo MCP server that can be deployed immediately.

## What gets created

### AWS Resources

| Resource | Description |
|----------|-------------|
| **CodeCommit Repository** | Git repo initialized with the template code on `main` branch |
| **IAM User** | Service user with `codecommit:GitPull` and `codecommit:GitPush` permissions (skipped if existing credentials provided) |
| **IAM Git Credentials** | HTTPS credentials for CodeCommit access |
| **Secrets Manager Secret** | Stores the Git password (auto-resolved by Hereya) |

### Template App Contents

The scaffolded repository contains a ready-to-deploy MCP server with:

- **8 todo tools** — CRUD operations, file upload/download, interactive widget
- **Aurora Serverless v2 PostgreSQL** — via `hereya/aws-postgres-serverless` (Data API, no VPC)
- **S3 file storage** — via `hereya/aws-file-storage` (prefix-scoped per app)
- **MCP App UI widget** — interactive todo detail with toggle done + attachment download
- **Database migrations** — numbered SQL files, auto-applied on startup
- **Lambda deployment** — via `hereya/aws-mcp-app-lambda` (API Gateway + OAuth authorizer)
- **Comprehensive CLAUDE.md** — guides the AI agent through the codebase

## Inputs

### Required Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `projectName` | string | Hereya project name (e.g. `myorg/my-mcp-app`). Used as CodeCommit repo name (sanitized: `/` replaced with `-`) and injected into `hereya.yaml` |
| `workspace` | string | Hereya workspace name. Injected into `hereya.yaml` as the default workspace |

### Template-Specific Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `organizationId` | string | `""` | Hereya organization ID for OAuth access control. Injected into all profiles of `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml` |
| `customDomain` | string | `""` | Custom domain for the MCP server endpoint (e.g. `myapp.example.com`). Injected into all profiles of `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml` |
| `deployWorkspace` | string | `""` | Name of the deployment workspace. Replaces `{{deployWorkspace}}` placeholder in `CLAUDE.md` for deploy commands |

### Optional Parameters (Existing IAM User)

When an existing IAM user with CodeCommit access is available, pass these to skip creating a new one:

| Parameter | Type | Description |
|-----------|------|-------------|
| `hereyaCodecommitIamUserName` | string | Existing IAM user name. Mutually exclusive with `hereyaCodecommitUserArn` |
| `hereyaCodecommitUserArn` | string | Existing IAM user ARN. Mutually exclusive with `hereyaCodecommitIamUserName` |
| `hereyaCodecommitUsername` | string | Existing Git HTTPS username (passed through as output) |
| `hereyaCodecommitPassword` | string | Existing Git HTTPS password (stored in Secrets Manager) |

When any of these are provided, the stack attaches a CodeCommit policy to the existing user instead of creating a new IAM user.

## Outputs

| Output | Description |
|--------|-------------|
| `hereyaGitRemoteUrl` | CodeCommit HTTPS clone URL (e.g. `https://git-codecommit.eu-west-1.amazonaws.com/v1/repos/myorg-my-mcp-app`) |
| `hereyaGitUsername` | Git HTTPS username for cloning and pushing |
| `hereyaGitPassword` | Secrets Manager ARN containing the Git HTTPS password. Hereya auto-resolves this to the actual password value |

## File Injection

During provisioning, the template files are copied and the following values are injected:

| File | What is injected |
|------|-----------------|
| `hereya.yaml` | `project` and `workspace` fields appended |
| `hereyaconfig/hereyavars/hereya--aws-mcp-app-lambda.yaml` | `customDomain`, `organizationId`, `oauthServerUrl`, `timeout` for all profiles (dev, staging, production) |
| `CLAUDE.md` | `{{deployWorkspace}}` placeholder replaced with actual workspace name |

## Usage

### As a Hereya template

```bash
hereya init --template hereya/lambda-mcp-template \
  --project myorg/my-app \
  --workspace my-workspace \
  organizationId=<org-id> \
  customDomain=myapp.example.com \
  deployWorkspace=myorg/my-staging
```

### After scaffolding

The created CodeCommit repo is a standalone project. Clone it and deploy:

```bash
git clone <hereyaGitRemoteUrl>
cd <repo-name>
npm install
npm run build
hereya deploy -w <deployWorkspace>
```

Then add the MCP server as a connector in Claude Desktop at `https://<customDomain>/mcp`.

## Infrastructure Packages in Template

The scaffolded app depends on three Hereya infrastructure packages:

| Package | Version | What it provides |
|---------|---------|-----------------|
| `hereya/aws-mcp-app-lambda` | 0.1.3 | Lambda function, API Gateway HTTP API v2, custom domain, OAuth Lambda authorizer, Secrets Manager integration |
| `hereya/aws-postgres-serverless` | 0.1.6 | Aurora Serverless v2 cluster (shared), isolated PostgreSQL database and user per app, Data API access |
| `hereya/aws-file-storage` | 0.1.1 | Shared S3 bucket with prefix-scoped IAM policy per app |
