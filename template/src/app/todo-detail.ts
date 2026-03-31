import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

interface Todo {
  id: number;
  title: string;
  done: boolean;
  file_key: string | null;
  download_url: string | null;
  created_at: string;
}

const app = new App({ name: "todo-detail", version: "1.0.0" }, {});

const root = document.getElementById("app")!;
let currentTodo: Todo | null = null;
let busy = false;

function applyContext(ctx: any) {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

app.onhostcontextchanged = (ctx) => applyContext(ctx);

function renderLoading() {
  root.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:center;padding:2rem;font-family:var(--host-font-family,system-ui,sans-serif);color:var(--color-text-secondary,#666);">
      Loading todo...
    </div>
  `;
}

function renderTodo(todo: Todo) {
  currentTodo = todo;

  const statusLabel = todo.done
    ? `<span style="background:#dcfce7;color:#166534;padding:2px 8px;border-radius:9999px;font-size:0.75rem;font-weight:500;">Done</span>`
    : `<span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:9999px;font-size:0.75rem;font-weight:500;">Pending</span>`;

  const toggleLabel = todo.done ? "Mark Pending" : "Mark Done";
  const toggleBg = todo.done ? "#f59e0b" : "#22c55e";

  const attachmentSection = todo.download_url
    ? `
      <div style="margin-top:0.75rem;padding:0.75rem;background:var(--color-background-secondary,#f9fafb);border-radius:8px;display:flex;align-items:center;gap:0.5rem;">
        <span style="font-size:1.1rem;">&#128206;</span>
        <button id="download-btn" style="background:none;border:none;color:#2563eb;cursor:pointer;font-size:0.85rem;word-break:break-all;text-align:left;padding:0;">
          ${escapeHtml(todo.file_key?.split("/").pop() ?? "attachment")}
        </button>
      </div>
    `
    : `
      <div style="margin-top:0.75rem;padding:0.75rem;background:var(--color-background-secondary,#f9fafb);border-radius:8px;color:var(--color-text-tertiary,#999);font-size:0.85rem;">
        No attachment
      </div>
    `;

  const parsedDate = new Date(todo.created_at);
  const createdDate = isNaN(parsedDate.getTime())
    ? todo.created_at ?? "Unknown"
    : parsedDate.toLocaleString();

  root.innerHTML = `
    <div style="font-family:var(--host-font-family,system-ui,sans-serif);padding:1.25rem;max-width:400px;">
      <div style="display:flex;align-items:flex-start;gap:0.75rem;">
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.25rem;">
            <span style="font-size:0.75rem;color:var(--color-text-tertiary,#999);">#${todo.id}</span>
            ${statusLabel}
          </div>
          <h2 style="margin:0;font-size:1.1rem;font-weight:600;line-height:1.3;${todo.done ? "text-decoration:line-through;color:var(--color-text-secondary,#666);" : ""}">
            ${escapeHtml(todo.title)}
          </h2>
        </div>
      </div>

      <div style="margin-top:0.75rem;">
        <button id="toggle-btn" style="background:${toggleBg};color:#fff;border:none;border-radius:6px;padding:6px 14px;font-size:0.85rem;cursor:pointer;font-weight:500;">
          ${toggleLabel}
        </button>
      </div>

      ${attachmentSection}

      <div style="margin-top:0.75rem;font-size:0.75rem;color:var(--color-text-tertiary,#999);">
        Created ${createdDate}
      </div>
    </div>
  `;

  // --- Bind toggle button ---
  document.getElementById("toggle-btn")!.addEventListener("click", () => toggleDone(todo));

  // --- Bind download button ---
  const dlBtn = document.getElementById("download-btn");
  if (dlBtn && todo.download_url) {
    dlBtn.addEventListener("click", () => {
      app.openLink({ url: todo.download_url! });
    });
  }
}

async function toggleDone(todo: Todo) {
  if (busy) return;
  busy = true;

  const btn = document.getElementById("toggle-btn") as HTMLButtonElement;
  btn.disabled = true;
  btn.textContent = todo.done ? "Marking pending..." : "Marking done...";

  try {
    await app.callServerTool({
      name: "complete_todo",
      arguments: { id: todo.id },
    });
    // Refresh the todo
    const result = await app.callServerTool({
      name: "get_todo",
      arguments: { id: todo.id },
    });
    const sc = result.structuredContent as { todo?: Todo } | undefined;
    if (sc?.todo) renderTodo(sc.todo);
  } catch (err) {
    console.error("toggleDone failed:", err);
    btn.disabled = false;
    btn.textContent = todo.done ? "Mark Pending" : "Mark Done";
  } finally {
    busy = false;
  }
}

function escapeHtml(s: string): string {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

app.ontoolinput = () => {};

app.ontoolresult = (result) => {
  try {
    const sc = result.structuredContent as { todo?: Todo } | undefined;
    if (sc?.todo) {
      renderTodo(sc.todo);
    }
  } catch {
    // ignore parse errors
  }
};

app.onteardown = async () => ({});
app.onerror = console.error;

renderLoading();

app.connect().then(() => {
  const ctx = app.getHostContext();
  if (ctx) applyContext(ctx);
});
