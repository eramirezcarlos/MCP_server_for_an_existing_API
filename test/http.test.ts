/**
 * End-to-end test of the HTTP entry point: starts src/http.ts as a child process,
 * points it at a local stub instead of openlibrary.org, and talks to it with a real
 * MCP client over HTTP.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

let stub: Server;
let server: ChildProcess;
let client: Client;
let port: number;

/** Asks the OS for a free port. */
async function freePort(): Promise<number> {
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise(resolve => probe.close(resolve));
    return port;
}

/** Sends a raw POST so the test can set any Host header. */
function post(host: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const req = httpRequest(
            { host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { Host: host, 'Content-Type': 'application/json' } },
            response => {
                response.resume();
                resolve(response.statusCode ?? 0);
            }
        );
        req.on('error', reject);
        req.end('{}');
    });
}

before(async () => {
    stub = createServer((request, response) => {
        const found = request.url?.startsWith('/subjects/dinosaurs.json');
        response.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(found ? { work_count: 1, works: [{ key: '/works/OL46881W', title: 'Jurassic Park' }] } : {}));
    });
    await new Promise<void>(resolve => stub.listen(0, '127.0.0.1', resolve));
    const stubPort = (stub.address() as AddressInfo).port;

    port = await freePort();
    server = spawn(process.execPath, ['--import', 'tsx', 'src/http.ts'], {
        env: { ...process.env, PORT: String(port), OPENLIBRARY_BASE_URL: `http://127.0.0.1:${stubPort}` },
        stdio: ['ignore', 'ignore', 'pipe']
    });
    // The server prints its banner to stderr once it is listening.
    await new Promise<void>((resolve, reject) => {
        server.stderr!.on('data', chunk => String(chunk).includes('listening') && resolve());
        server.on('exit', code => reject(new Error(`HTTP server exited early with code ${code}`)));
    });

    client = new Client({ name: 'test-client', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
});

after(async () => {
    await client?.close();
    server?.kill();
    stub?.close();
});

test('serves the same three tools over HTTP', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['books_by_subject', 'get_book_details', 'search_books']);
});

test('a tool call works over HTTP', async () => {
    const result: any = await client.callTool({ name: 'books_by_subject', arguments: { subject: 'dinosaurs' } });
    assert.equal(JSON.parse(result.content[0].text).books[0].title, 'Jurassic Park');
});

test('GET /health answers 200', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
});

test('unknown paths answer 404', async () => {
    assert.equal((await fetch(`http://127.0.0.1:${port}/nope`)).status, 404);
});

test('a request with an unexpected Host header is rejected', async () => {
    assert.equal(await post('evil.example.com'), 403);
    assert.notEqual(await post(`127.0.0.1:${port}`), 403);
});
