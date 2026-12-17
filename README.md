# openlibrary-mcp

An [MCP](https://modelcontextprotocol.io) server that lets an AI model look up books in
[Open Library](https://openlibrary.org). Ask Claude "build me a reading list about the
American Revolution" and it calls this server's tools to answer with real catalogue data.

Built with TypeScript and the official MCP SDK. No API key is needed.

## What I built

I designed and wrote this server to show how an existing REST API can be opened up to AI
assistants through the Model Context Protocol, without changing the API itself:

- **Three MCP tools** (`server.ts`) with Zod input validation and `readOnlyHint` annotations, so
  any MCP client (Claude Desktop, Claude Code, Cursor) knows exactly what each tool does.
- **A clean REST client** (`openlibrary.ts`) kept separate from the MCP code, which trims each
  response to the fields a model needs.
- **Two transports from one codebase**: stdio for local clients and Streamable HTTP for remote
  ones, with host allow-listing for deployment.
- **End-to-end tests** (11, on Node's test runner) that start the real server and talk to it with
  a real MCP client over both stdio and HTTP, against a local stub of the API.

**Stack:** TypeScript, Node.js, MCP SDK, Zod.

## How it works

```mermaid
flowchart LR
    A["AI app<br/>(Claude, Cursor)"] -- "MCP over stdio or HTTP" --> B["openlibrary-mcp<br/>(this server)"]
    B -- "REST / JSON" --> C["openlibrary.org"]
```

The model never calls the REST API directly. It reads each tool's name, description and
input schema, decides which tool fits the question, and sends the arguments. The server
validates them, calls Open Library, and returns a trimmed result.

| Tool | What it does | REST endpoint it wraps |
| --- | --- | --- |
| `search_books` | Free-text search by title, author or keywords | `GET /search.json` |
| `books_by_subject` | Lists books under a topic | `GET /subjects/{subject}.json` |
| `get_book_details` | Description and subjects of one book | `GET /works/{id}.json` |

Design choices:

- **Small responses.** Each tool returns only the fields a model needs, not the raw payload.
- **Errors are answers.** A failed request comes back as a tool result with `isError`, so the
  model can retry or explain, instead of the server crashing.
- **Validation first.** Zod schemas reject bad arguments before any HTTP call is made.
- **Read-only.** Every tool is annotated `readOnlyHint`, so clients know nothing is modified.

## Run it

Requires Node.js 20 or later.

```bash
npm install
npm test          # end-to-end tests against a local stub API
npm run inspect   # opens the MCP Inspector to call the tools by hand
```

## Connect it to Claude

Build once, then register the compiled file with an absolute path:

```bash
npm run build
```

**Claude Code**

```bash
claude mcp add openlibrary -- node /absolute/path/to/openlibrary-mcp/dist/index.js
```

**Claude Desktop**: Settings → Developer → Edit Config, then add this to
`claude_desktop_config.json` and restart the app:

```json
{
    "mcpServers": {
        "openlibrary": {
            "command": "node",
            "args": ["/absolute/path/to/openlibrary-mcp/dist/index.js"]
        }
    }
}
```

Then try: *"Find five books about dinosaurs for a grade 4 class and summarize each one."*

## Run it over HTTP

The same tools can be served over HTTP for remote clients:

```bash
npm run dev:http
# openlibrary-mcp is listening on http://127.0.0.1:3000/mcp
```

Check it from another terminal:

```bash
curl http://127.0.0.1:3000/health

curl -X POST http://127.0.0.1:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

By default the server only accepts requests addressed to localhost. To deploy it, bind to
all interfaces and name the public hostname:

```bash
npm run build
HOST=0.0.0.0 PORT=8080 MCP_ALLOWED_HOSTS=my-app.example.com npm run start:http
```

The HTTP endpoint has no authentication. That is acceptable here because every tool only
reads public data, but add authentication before exposing anything private.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENLIBRARY_BASE_URL` | `https://openlibrary.org` | Point the server at another host (used by the tests) |
| `OPENLIBRARY_USER_AGENT` | `openlibrary-mcp/0.1 (portfolio project)` | Identifies this client to Open Library |
| `PORT` | `3000` | HTTP only: port to listen on |
| `HOST` | `127.0.0.1` | HTTP only: address to bind; use `0.0.0.0` in a container |
| `MCP_ALLOWED_HOSTS` | localhost only | HTTP only: comma-separated hostnames clients may use to reach the server |

## Project layout

```
src/server.ts        MCP server: tool definitions and handlers
src/index.ts         Entry point for stdio (local clients)
src/http.ts          Entry point for HTTP (remote clients)
src/openlibrary.ts   REST client: no MCP code, only HTTP and data mapping
test/server.test.ts  Starts the stdio server and talks to it with a real MCP client
test/http.test.ts    Same, over HTTP
```

## License

MIT
