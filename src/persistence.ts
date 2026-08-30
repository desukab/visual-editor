import type {EditorState, ReviewComment} from "./types";
import defaultState from "./editor-state.json";
import defaultComments from "./editor-comments.json";

/**
 * Persistence is the single seam between the editor UI and wherever its data
 * lives. Phase 0 decoupled this from the Vite dev server so the editor runs
 * as a standalone web app (and later, inside Capacitor) with no Node backend.
 *
 * The interface mirrors the contract the original Vite API exposed
 * (`/api/state`, `/api/comments`, `/api/upload`): saving state, mutating the
 * comment list (each mutation returns the full updated list), and uploading a
 * replacement image (returns an asset reference the caller stores in
 * `assetOverrides`).
 */
export interface Persistence {
	loadState(): Promise<EditorState>;
	saveState(state: EditorState): Promise<void>;
	loadComments(): Promise<ReviewComment[]>;
	addComment(comment: ReviewComment): Promise<ReviewComment[]>;
	updateComment(comment: ReviewComment): Promise<ReviewComment[]>;
	deleteComment(id: string): Promise<ReviewComment[]>;
	uploadImage(id: string, name: string, dataUrl: string): Promise<string>;
}

const LS_STATE = "ve:state";
const LS_COMMENTS = "ve:comments";

const read = <T,>(key: string, fallback: T): T => {
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : fallback;
	} catch {
		return fallback;
	}
};
const write = (key: string, value: unknown): void => {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch (error) {
		console.error("persistence: failed to write", key, error);
	}
};

/**
 * Zero-server backend. State, comments, and replacement images all live in
 * localStorage as JSON / data-URIs, so they survive across sessions on any
 * device (browser, WebView, or Capacitor) with no backend required. If storage
 * is empty on first load it seeds from the committed default files.
 */
export const LocalStoragePersistence: Persistence = {
	async loadState() {
		return read<EditorState>(LS_STATE, defaultState as unknown as EditorState);
	},
	async saveState(state) {
		write(LS_STATE, state);
	},
	async loadComments() {
		return read<ReviewComment[]>(LS_COMMENTS, defaultComments as unknown as ReviewComment[]);
	},
	async addComment(comment) {
		const next = [...(await this.loadComments()), comment];
		write(LS_COMMENTS, next);
		return next;
	},
	async updateComment(comment) {
		const next = (await this.loadComments()).map((item) =>
			item.id === comment.id ? comment : item
		);
		write(LS_COMMENTS, next);
		return next;
	},
	async deleteComment(id) {
		const next = (await this.loadComments()).filter((item) => item.id !== id);
		write(LS_COMMENTS, next);
		return next;
	},
	async uploadImage(_id, _name, dataUrl) {
		// Keep the image inline as a data-URI so it works with no public/ dir.
		return dataUrl;
	},
};

const api = async <T,>(path: string, body?: unknown): Promise<T> => {
	const response = await fetch(
		path,
		body ? {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)} : undefined
	);
	if (!response.ok) throw new Error(await response.text());
	return response.json() as Promise<T>;
};

/**
 * Optional backend that talks to the (local, dev-only) Vite API from
 * vite.config.ts. Used when VISUAL_EDITOR_SERVER / VITE_USE_SERVER is set, so
 * desktop development can keep persisting to JSON files if desired.
 */
export const ServerPersistence: Persistence = {
	async loadState() {
		// The dev server has no GET /api/state; start from the default and let
		// the app overwrite from the file that the server maintains. Reads are
		// not supported here, matching the original app (which never loaded
		// state from the server on mount — it imported the JSON directly).
		return defaultState as unknown as EditorState;
	},
	async saveState(state) {
		await api("/api/state", state);
	},
	async loadComments() {
		return api<ReviewComment[]>("/api/comments");
	},
	async addComment(comment) {
		return api<ReviewComment[]>("/api/comments", {action: "add", comment});
	},
	async updateComment(comment) {
		return api<ReviewComment[]>("/api/comments", {action: "update", comment});
	},
	async deleteComment(id) {
		return api<ReviewComment[]>("/api/comments", {action: "delete", id});
	},
	async uploadImage(id, name, dataUrl) {
		const result = await api<{path: string}>("/api/upload", {id, name, dataUrl});
		return result.path;
	},
};

const serverEnabled =
	(typeof window !== "undefined" && (window as unknown as {VISUAL_EDITOR_SERVER?: boolean}).VISUAL_EDITOR_SERVER === true) ||
	typeof import.meta !== "undefined" && (import.meta as {env?: Record<string, string | undefined>}).env?.VITE_USE_SERVER === "1";

export const persistence: Persistence = serverEnabled ? ServerPersistence : LocalStoragePersistence;
