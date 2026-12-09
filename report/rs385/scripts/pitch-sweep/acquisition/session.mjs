// A reusable MCP session through the broker: export open(slot) -> call(tool,args)
export async function open(slot) {
  const base = `http://127.0.0.1:3000/${slot}/mcp`;
  const H = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  const parse = async (r) => { const t = await r.text(); const d = t.trimStart().startsWith("{") ? t : t.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5)).pop(); return JSON.parse(d); };
  const init = await fetch(base, { method: "POST", headers: H, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-build", version: "0" } } }) });
  const sid = init.headers.get("mcp-session-id"); await init.text();
  const S = { ...H, "mcp-session-id": sid, "mcp-protocol-version": "2025-11-25" };
  await fetch(base, { method: "POST", headers: S, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).then(r => r.text());
  let id = 10;
  return async (name, args = {}, raw = false) => {
    const r = await parse(await fetch(base, { method: "POST", headers: S, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method: "tools/call", params: { name, arguments: args } }) }));
    if (r.error) throw new Error(`${name}: ${r.error.message}`);
    if (raw) return r.result;
    const text = r.result.content?.map(c => c.text).join("") ?? "";
    if (r.result.isError) throw new Error(`${name}: ${text}`);
    try { return JSON.parse(text); } catch { return text; }
  };
}
