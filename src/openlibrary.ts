/**
 * Thin client for the public Open Library REST API (https://openlibrary.org/developers/api).
 *
 * This file knows nothing about MCP. It only turns REST responses into small,
 * predictable objects, so the tool handlers in index.ts stay short.
 */

// Overridable so tests can point the client at a local stub server.
const BASE_URL = (process.env.OPENLIBRARY_BASE_URL ?? 'https://openlibrary.org').replace(/\/$/, '');

// Open Library asks API clients to identify themselves. Put your own contact here.
const USER_AGENT = process.env.OPENLIBRARY_USER_AGENT ?? 'openlibrary-mcp/0.1 (portfolio project)';

const TIMEOUT_MS = 10_000;

export class OpenLibraryError extends Error {}

export interface BookSummary {
    workId: string;
    title: string;
    authors: string[];
    firstPublishYear: number | null;
    editionCount: number | null;
    url: string;
}

export interface BookDetails {
    workId: string;
    title: string;
    description: string | null;
    subjects: string[];
    url: string;
}

async function getJson(path: string, params: Record<string, string> = {}): Promise<any> {
    const url = new URL(BASE_URL + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

    let response: Response;
    try {
        response = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
    } catch (cause) {
        throw new OpenLibraryError(`Could not reach Open Library (${(cause as Error).message}).`);
    }

    if (response.status === 404) throw new OpenLibraryError('Open Library has no record for that request.');
    if (!response.ok) throw new OpenLibraryError(`Open Library answered with HTTP ${response.status}.`);
    return response.json();
}

/** "/works/OL46881W" -> "OL46881W" */
function toWorkId(key: string): string {
    return key.replace('/works/', '');
}

function workUrl(workId: string): string {
    return `https://openlibrary.org/works/${workId}`;
}

/** Free-text search across titles, authors and subjects. */
export async function searchBooks(query: string, limit: number): Promise<BookSummary[]> {
    const data = await getJson('/search.json', {
        q: query,
        limit: String(limit),
        // Asking only for the fields we use keeps the response small and fast.
        fields: 'key,title,author_name,first_publish_year,edition_count'
    });

    return (data.docs ?? []).map((doc: any): BookSummary => {
        const workId = toWorkId(doc.key);
        return {
            workId,
            title: doc.title,
            authors: doc.author_name ?? [],
            firstPublishYear: doc.first_publish_year ?? null,
            editionCount: doc.edition_count ?? null,
            url: workUrl(workId)
        };
    });
}

/** Books catalogued under a subject, e.g. "dinosaurs" or "american revolution". */
export async function booksBySubject(subject: string, limit: number): Promise<{ total: number; books: BookSummary[] }> {
    // Subject keys are lowercase with underscores: "American Revolution" -> "american_revolution".
    const key = subject.trim().toLowerCase().replace(/\s+/g, '_');
    const data = await getJson(`/subjects/${encodeURIComponent(key)}.json`, { limit: String(limit) });

    const books = (data.works ?? []).map((work: any): BookSummary => {
        const workId = toWorkId(work.key);
        return {
            workId,
            title: work.title,
            authors: (work.authors ?? []).map((author: any) => author.name),
            firstPublishYear: work.first_publish_year ?? null,
            editionCount: work.edition_count ?? null,
            url: workUrl(workId)
        };
    });

    return { total: data.work_count ?? books.length, books };
}

/** Description and subjects for one work. */
export async function getBookDetails(workId: string): Promise<BookDetails> {
    const data = await getJson(`/works/${encodeURIComponent(workId)}.json`);

    // The API returns the description either as a plain string or as { type, value }.
    const rawDescription = typeof data.description === 'string' ? data.description : data.description?.value;

    return {
        workId,
        title: data.title,
        description: rawDescription ? String(rawDescription).replace(/\r\n/g, '\n').trim() : null,
        subjects: (data.subjects ?? []).slice(0, 25),
        url: workUrl(workId)
    };
}
