#!/usr/bin/env node
/**
 * openlibrary-mcp over HTTP: the entry point for remote clients.
 *
 *   AI app  <-- MCP over HTTP (POST /mcp) -->  this server  <-- REST -->  openlibrary.org
 *
 * Same tools as the stdio version; only the transport changes.
 *
 * Environment variables:
 *   PORT               Port to listen on. Default 3000.
 *   HOST               Address to bind. Default 127.0.0.1 (this machine only).
 *                      Use 0.0.0.0 inside a container or on a hosting platform.
 *   MCP_ALLOWED_HOSTS  Comma-separated hostnames clients may use to reach the server,
 *                      e.g. "my-app.onrender.com". Default: localhost only.
 */
import { createServer as createHttpServer } from 'node:http';

import { hostHeaderValidation, localhostHostValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';

import { createServer } from './server.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';
const MCP_PATH = '/mcp';

// Rejects requests whose Host header is not expected. This blocks DNS rebinding,
// where a malicious web page tricks a browser into calling a server on your machine.
const allowedHosts = (process.env.MCP_ALLOWED_HOSTS ?? '')
    .split(',')
    .map(host => host.trim())
    .filter(Boolean);
const isHostAllowed = allowedHosts.length > 0 ? hostHeaderValidation(allowedHosts) : localhostHostValidation();

// createMcpHandler builds a fresh McpServer for each request, so the server holds
// no state between calls and can run as several instances behind a load balancer.
const handleMcp = toNodeHandler(createMcpHandler(createServer), {
    onerror: error => console.error('MCP handler error:', error.message)
});

const httpServer = createHttpServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');

    // Plain endpoint for uptime checks; hosting platforms ask for one.
    if (pathname === '/health') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ status: 'ok' }));
        return;
    }

    if (pathname !== MCP_PATH) {
        response.writeHead(404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: `Not found. The MCP endpoint is ${MCP_PATH}` }));
        return;
    }

    if (!isHostAllowed(request, response)) return; // already answered with 403
    void handleMcp(request, response);
});

httpServer.listen(PORT, HOST, () => {
    console.error(`openlibrary-mcp is listening on http://${HOST}:${PORT}${MCP_PATH}`);
});
