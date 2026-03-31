import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import { sql, initDb } from "../db.js";
import { getUploadUrl, getDownloadUrl, deleteFile } from "../storage.js";

const RESOURCE_URI = "ui://widget/todo-detail.html";

let dbInitialized = false;

async function ensureDb() {
  if (!dbInitialized) {
    await initDb();
    dbInitialized = true;
  }
}

export function registerTools(server: McpServer) {
  // --- Add todo ---
  server.registerTool(
    "add_todo",
    {
      title: "Add Todo",
      description: "Create a new todo item",
      inputSchema: {
        title: z.string().describe("The todo title"),
      },
    },
    async ({ title }) => {
      await ensureDb();
      const result = await sql(
        `INSERT INTO todos (title) VALUES (:title) RETURNING id, title, done, created_at`,
        [{ name: "title", value: { stringValue: title } }]
      );
      const row = result.records![0];
      return {
        content: [
          {
            type: "text" as const,
            text: `Created todo #${row[0].longValue}: "${row[1].stringValue}"`,
          },
        ],
      };
    }
  );

  // --- List todos ---
  server.registerTool(
    "list_todos",
    {
      title: "List Todos",
      description: "List all todo items",
      inputSchema: {
        show_done: z
          .boolean()
          .optional()
          .default(true)
          .describe("Include completed todos"),
      },
    },
    async ({ show_done }) => {
      await ensureDb();
      const query = show_done
        ? "SELECT id, title, done, file_key, created_at FROM todos ORDER BY id"
        : "SELECT id, title, done, file_key, created_at FROM todos WHERE done = false ORDER BY id";
      const result = await sql(query);

      const todos = await Promise.all(
        (result.records || []).map(async (row) => {
          const fileKey = row[3].isNull ? null : row[3].stringValue;
          return {
            id: row[0].longValue,
            title: row[1].stringValue,
            done: row[2].booleanValue,
            file_key: fileKey,
            download_url: fileKey ? await getDownloadUrl(fileKey) : null,
            created_at: row[4].stringValue,
          };
        })
      );

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(todos, null, 2) },
        ],
      };
    }
  );

  // --- Complete todo (toggle done/pending) ---
  registerAppTool(
    server,
    "complete_todo",
    {
      title: "Complete Todo",
      description: "Mark a todo as done",
      inputSchema: {
        id: z.number().describe("The todo ID"),
      },
      _meta: {
        ui: { resourceUri: RESOURCE_URI },
      },
    },
    async ({ id }) => {
      await ensureDb();
      await sql(`UPDATE todos SET done = NOT done WHERE id = :id`, [
        { name: "id", value: { longValue: id } },
      ]);
      return {
        content: [
          { type: "text" as const, text: `Todo #${id} toggled` },
        ],
      };
    }
  );

  // --- Delete todo ---
  server.registerTool(
    "delete_todo",
    {
      title: "Delete Todo",
      description: "Delete a todo and its attachment",
      inputSchema: {
        id: z.number().describe("The todo ID"),
      },
    },
    async ({ id }) => {
      await ensureDb();
      const result = await sql(`SELECT file_key FROM todos WHERE id = :id`, [
        { name: "id", value: { longValue: id } },
      ]);
      const fileKey = result.records?.[0]?.[0]?.stringValue;
      if (fileKey) {
        try {
          await deleteFile(fileKey);
        } catch {
          // Ignore if file already gone
        }
      }
      await sql(`DELETE FROM todos WHERE id = :id`, [
        { name: "id", value: { longValue: id } },
      ]);
      return {
        content: [
          { type: "text" as const, text: `Todo #${id} deleted` },
        ],
      };
    }
  );

  // --- Get upload URL ---
  server.registerTool(
    "get_upload_url",
    {
      title: "Get Upload URL",
      description:
        "Get a presigned S3 URL to upload a file for a todo. Upload via HTTP PUT to the returned URL.",
      inputSchema: {
        todo_id: z.number().describe("The todo ID"),
        filename: z.string().describe("Filename (e.g. notes.txt)"),
        content_type: z
          .string()
          .optional()
          .default("application/octet-stream")
          .describe("MIME type of the file"),
      },
    },
    async ({ todo_id, filename, content_type }) => {
      await ensureDb();
      const { url, key } = await getUploadUrl(todo_id, filename, content_type);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ upload_url: url, key, todo_id, filename }, null, 2),
          },
        ],
      };
    }
  );

  // --- Attach file (by S3 key) ---
  server.registerTool(
    "attach_file",
    {
      title: "Attach File",
      description:
        "Link an uploaded S3 file to a todo. Use get_upload_url first to upload the file, then call this with the returned key.",
      inputSchema: {
        todo_id: z.number().describe("The todo ID"),
        file_key: z.string().describe("The S3 key returned by get_upload_url"),
      },
    },
    async ({ todo_id, file_key }) => {
      await ensureDb();
      await sql(`UPDATE todos SET file_key = :key WHERE id = :id`, [
        { name: "key", value: { stringValue: file_key } },
        { name: "id", value: { longValue: todo_id } },
      ]);
      const downloadUrl = await getDownloadUrl(file_key);
      return {
        content: [
          {
            type: "text" as const,
            text: `File attached to todo #${todo_id}\nKey: ${file_key}\nDownload: ${downloadUrl}`,
          },
        ],
      };
    }
  );

  // --- Get attachment ---
  server.registerTool(
    "get_attachment",
    {
      title: "Get Attachment",
      description: "Get a presigned download URL for the file attached to a todo",
      inputSchema: {
        todo_id: z.number().describe("The todo ID"),
      },
    },
    async ({ todo_id }) => {
      await ensureDb();
      const result = await sql(`SELECT file_key FROM todos WHERE id = :id`, [
        { name: "id", value: { longValue: todo_id } },
      ]);
      const fileKey = result.records?.[0]?.[0]?.stringValue;
      if (!fileKey) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Todo #${todo_id} has no attachment`,
            },
          ],
        };
      }
      const downloadUrl = await getDownloadUrl(fileKey);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                todo_id,
                file_key: fileKey,
                filename: fileKey.split("/").pop(),
                download_url: downloadUrl,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // --- Get single todo (with widget UI) ---
  registerAppTool(
    server,
    "get_todo",
    {
      title: "Get Todo",
      description: "Get details of a single todo item with interactive UI",
      inputSchema: {
        id: z.number().describe("The todo ID"),
      },
      _meta: {
        ui: { resourceUri: RESOURCE_URI },
      },
    },
    async ({ id }) => {
      await ensureDb();
      const result = await sql(
        `SELECT id, title, done, file_key, created_at FROM todos WHERE id = :id`,
        [{ name: "id", value: { longValue: id } }]
      );
      const row = result.records?.[0];
      if (!row) {
        return {
          content: [{ type: "text" as const, text: `Todo #${id} not found` }],
        };
      }
      const fileKey = row[3].isNull ? null : row[3].stringValue;
      const todo = {
        id: row[0].longValue,
        title: row[1].stringValue,
        done: row[2].booleanValue,
        file_key: fileKey,
        download_url: fileKey ? await getDownloadUrl(fileKey!) : null,
        created_at: row[4].stringValue,
      };
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(todo, null, 2) },
        ],
        structuredContent: { todo },
      };
    }
  );

  // --- Widget UI resource ---
  const detailHtmlPath = path.join(__dirname, "todo-detail.html");
  registerAppResource(
    server,
    RESOURCE_URI,
    RESOURCE_URI,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => {
      const html = fs.readFileSync(detailHtmlPath, "utf-8");
      return {
        contents: [
          {
            uri: RESOURCE_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
          },
        ],
      };
    }
  );
}
