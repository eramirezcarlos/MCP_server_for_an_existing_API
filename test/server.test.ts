/**
 * End-to-end test: starts the real server as a child process, connects a real MCP
 * client to it, and points the server at a local stub instead of openlibrary.org.
 * Run with: npm test
 */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

// Canned responses in the same shape the real API returns.
const routes: Record<string, unknown> = {
    '/search.json': {
        num_found: 1,
        docs: [
            { key: '/works/OL46881W', title: 'Jurassic Park', author_name: ['Michael Crichton'], first_publish_year: 1990, edition_count: 94 }
        ]
    },
    '/subjects/american_revolution.json': {
        work_count: 7543,
        works: [{ key: '/works/OL262460W', title: 'The Lost World', authors: [{ name: 'Arthur Conan Doyle' }], first_publish_year: 1900 }]
    },
    '/works/OL46881W.json': {
        title: 'Jurassic Park',
        description: { type: '/type/text', value: 'A 1990 science fiction novel.\r\nSecond line.' },
        subjects: ['dinosaurs', 'chaos theory']
    }
};

let stub: Server;
let client: Client;
const requests: string[] = [];

before(async () => {
    stub = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://stub');
        requests.push(url.pathname + url.search);
        const body = routes[url.pathname];
        response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body ?? { error: 'notfound' }));
    });
    await new Promise<void>(resolve => stub.listen(0, '127.0.0.1', resolve));
    const { port } = stub.address() as AddressInfo;

    client = new Client({ name: 'test-client', version: '0.0.0' });
    await client.connect(
        new StdioClientTransport({
            command: process.execPath,
            args: ['--import', 'tsx', 'src/index.ts'],
            env: { ...(process.env as Record<string, string>), OPENLIBRARY_BASE_URL: `http://127.0.0.1:${port}` },
            stderr: 'ignore'
        })
    );
});

after(async () => {
    await client?.close();
    stub?.close();
});

function textOf(result: any): string {
    return result.content[0].text;
}

test('lists the three tools with input schemas', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['books_by_subject', 'get_book_details', 'search_books']);
    for (const tool of tools) assert.equal(tool.inputSchema.type, 'object');
});

test('search_books maps the REST response and applies the default limit', async () => {
    const result = await client.callTool({ name: 'search_books', arguments: { query: 'jurassic park' } });
    const [book] = JSON.parse(textOf(result));
    assert.equal(book.workId, 'OL46881W');
    assert.deepEqual(book.authors, ['Michael Crichton']);
    assert.match(requests.at(-1)!, /limit=5/);
});

test('books_by_subject converts the subject to an Open Library key', async () => {
    const result = await client.callTool({ name: 'books_by_subject', arguments: { subject: 'American Revolution', limit: 1 } });
    const data = JSON.parse(textOf(result));
    assert.equal(data.total, 7543);
    assert.equal(data.books[0].authors[0], 'Arthur Conan Doyle');
});

test('get_book_details handles the object form of description', async () => {
    const result = await client.callTool({ name: 'get_book_details', arguments: { workId: 'OL46881W' } });
    assert.equal(JSON.parse(textOf(result)).description, 'A 1990 science fiction novel.\nSecond line.');
});

test('an unknown book comes back as a tool error, not a crash', async () => {
    const result = await client.callTool({ name: 'get_book_details', arguments: { workId: 'OL999W' } });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /no record/);
});

test('invalid arguments are rejected before any HTTP call', async () => {
    const before = requests.length;
    const result = await client.callTool({ name: 'get_book_details', arguments: { workId: 'not-an-id' } }).catch(error => ({
        isError: true,
        content: [{ text: String(error) }]
    }));
    assert.equal(result.isError, true);
    assert.equal(requests.length, before);
});
