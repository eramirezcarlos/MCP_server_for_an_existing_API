#!/usr/bin/env node
/**
 * openlibrary-mcp over stdio: the entry point for local clients.
 *
 *   AI app (Claude, Cursor, ...)  <-- MCP over stdio -->  this server  <-- REST -->  openlibrary.org
 *
 * The client starts this file as a child process and talks to it through stdin and stdout.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { createServer } from './server.js';

serveStdio(createServer);

// stdout carries the protocol, so logs must go to stderr. A stray console.log breaks the connection.
console.error('openlibrary-mcp is running on stdio');
