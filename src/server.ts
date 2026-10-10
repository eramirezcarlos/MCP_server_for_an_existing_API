/**
 * The MCP server itself: tool definitions and handlers.
 *
 * This file does not know how it is being served. src/index.ts exposes it over
 * stdio and src/http.ts over HTTP; both call createServer().
 */
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { booksBySubject, getBookDetails, OpenLibraryError, searchBooks } from './openlibrary.js';

/** Wraps a result as the text block MCP expects. */
function ok(data: unknown) {
    return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

/**
 * Reports a failure to the model instead of crashing. With isError set, the model
 * reads the message and can retry with different arguments or tell the user.
 */
function fail(error: unknown) {
    const message = error instanceof OpenLibraryError ? error.message : `Unexpected error: ${(error as Error).message}`;
    return { content: [{ type: 'text' as const, text: message }], isError: true };
}

// Every tool here only reads public data, which lets clients skip confirmation prompts.
const readOnly = { readOnlyHint: true, openWorldHint: true };

const limit = z.number().int().min(1).max(20).default(5).describe('How many books to return (1-20).');

/** Builds the server and registers its tools. Shared by the stdio and HTTP entry points. */
export function createServer(): McpServer {
    const server = new McpServer({ name: 'openlibrary-mcp', version: '0.1.0' });

    server.registerTool(
        'search_books',
        {
            title: 'Search books',
            description:
                'Search Open Library by free text: a title, an author, or keywords. ' +
                'Returns matching books with a workId you can pass to get_book_details.',
            inputSchema: z.object({
                query: z.string().min(2).describe('What to search for, e.g. "charlotte\'s web" or "roald dahl".'),
                limit
            }),
            annotations: readOnly
        },
        async ({ query, limit }) => {
            try {
                const books = await searchBooks(query, limit);
                return ok(books.length > 0 ? books : `No books found for "${query}".`);
            } catch (error) {
                return fail(error);
            }
        }
    );

    server.registerTool(
        'books_by_subject',
        {
            title: 'Books by subject',
            description:
                'List books catalogued under a subject, such as "dinosaurs", "fractions" or "american revolution". ' +
                'Use this to build a reading list on a topic.',
            inputSchema: z.object({
                subject: z.string().min(2).describe('The topic, in plain English.'),
                limit
            }),
            annotations: readOnly
        },
        async ({ subject, limit }) => {
            try {
                const result = await booksBySubject(subject, limit);
                return ok(result.books.length > 0 ? result : `No books are catalogued under "${subject}".`);
            } catch (error) {
                return fail(error);
            }
        }
    );

    server.registerTool(
        'get_book_details',
        {
            title: 'Book details',
            description: 'Get the description and subjects of one book, using a workId from the other tools.',
            inputSchema: z.object({
                workId: z
                    .string()
                    .regex(/^OL\d+W$/, 'A workId looks like OL46881W.')
                    .describe('Open Library work ID, e.g. "OL46881W".')
            }),
            annotations: readOnly
        },
        async ({ workId }) => {
            try {
                return ok(await getBookDetails(workId));
            } catch (error) {
                return fail(error);
            }
        }
    );

    return server;
}
