import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Checkbox } from "@ariakit/react";
import { matchSorter } from "match-sorter";
import "./App.css";

interface SnapshotRecipe {
    id: string;
    type?: string;
    outputs?: string[];
    inputs?: string[];
}

interface SnapshotData {
    items?: string[];
    blocks?: string[];
    fluids?: string[];
    recipeTypes?: string[];
    tags?: Record<string, Record<string, string[]>>;
    recipes?: SnapshotRecipe[];
}

interface RunnerError {
    type: string;
    message: string;
    file?: string;
    line?: number;
    column?: number;
}

interface ApiDumpResponse {
    snapshot: SnapshotData | null;
    updatedAt?: string;
}

interface ApiErrorsResponse {
    errors: RunnerError[];
    updatedAt?: string;
}

interface ApiSettings {
    instancePath?: string;
    logPath?: string;
    snapshotPath?: string;
}

interface IdEntry {
    id: string;
    name: string;
    type: string;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    if (!res.ok) {
        throw new Error(`${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
}

function nameFromId(id: string) {
    const raw = id.startsWith("#") ? id.slice(1) : id;
    const last = raw.includes(":") ? raw.split(":")[1] : raw;
    return last.replace(/_/g, " ");
}

function parseStack(entry: string) {
    const match = entry.match(/^(\d+)\s*x\s+(.+)$/i);
    if (match) {
        return { id: match[2].trim(), qty: Number(match[1]), chance: 1 };
    }
    return { id: entry, qty: 1, chance: 1 };
}

function App() {
    const [snapshot, setSnapshot] = useState<SnapshotData | null>(null);
    const [dumpUpdatedAt, setDumpUpdatedAt] = useState<string | undefined>();
    const [errors, setErrors] = useState<RunnerError[]>([]);
    const [errorsUpdatedAt, setErrorsUpdatedAt] = useState<string | undefined>();
    const [settings, setSettings] = useState<ApiSettings>({});
    const [instanceInput, setInstanceInput] = useState("");
    const [query, setQuery] = useState("");
    const [includeInputs, setIncludeInputs] = useState(true);
    const [includeOutputs, setIncludeOutputs] = useState(true);
    const [commandStatus, setCommandStatus] = useState<string | null>(null);
    const [backendOnline, setBackendOnline] = useState(true);
    const [showAllIds, setShowAllIds] = useState(false);
    const [showAllRecipes, setShowAllRecipes] = useState(false);

    useEffect(() => {
        fetchJson<ApiSettings>("/api/settings")
            .then((data) => {
                setSettings(data);
                setInstanceInput(data.instancePath ?? "");
                setBackendOnline(true);
            })
            .catch(() => setBackendOnline(false));

        fetchJson<ApiDumpResponse>("/api/dump")
            .then((data) => {
                setSnapshot(data.snapshot);
                setDumpUpdatedAt(data.updatedAt);
                setBackendOnline(true);
            })
            .catch(() => setBackendOnline(false));

        fetchJson<ApiErrorsResponse>("/api/errors")
            .then((data) => {
                setErrors(data.errors);
                setErrorsUpdatedAt(data.updatedAt);
                setBackendOnline(true);
            })
            .catch(() => setBackendOnline(false));
    }, []);

    useEffect(() => {
        let cancelled = false;
        async function pollErrors(since?: string) {
            while (!cancelled) {
                let resp: { updatedAt?: string };
                try {
                    resp = await fetchJson<{ updatedAt?: string }>(
                        `/api/errors_wait${since ? `?since=${encodeURIComponent(since)}` : ""}`,
                    );
                    setBackendOnline(true);
                } catch {
                    setBackendOnline(false);
                    await new Promise((r) => setTimeout(r, 1000));
                    continue;
                }
                if (cancelled) {
                    return;
                }
                if (resp.updatedAt && resp.updatedAt !== since) {
                    const data = await fetchJson<ApiErrorsResponse>("/api/errors");
                    setErrors(data.errors);
                    setErrorsUpdatedAt(data.updatedAt);
                    since = data.updatedAt;
                }
            }
        }
        pollErrors(errorsUpdatedAt).catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [errorsUpdatedAt]);

    useEffect(() => {
        let cancelled = false;
        async function pollDump(since?: string) {
            while (!cancelled) {
                let resp: { updatedAt?: string };
                try {
                    resp = await fetchJson<{ updatedAt?: string }>(
                        `/api/dump_wait${since ? `?since=${encodeURIComponent(since)}` : ""}`,
                    );
                    setBackendOnline(true);
                } catch {
                    setBackendOnline(false);
                    await new Promise((r) => setTimeout(r, 1000));
                    continue;
                }
                if (cancelled) {
                    return;
                }
                if (resp.updatedAt && resp.updatedAt !== since) {
                    const data = await fetchJson<ApiDumpResponse>("/api/dump");
                    setSnapshot(data.snapshot);
                    setDumpUpdatedAt(data.updatedAt);
                    since = data.updatedAt;
                }
            }
        }
        pollDump(dumpUpdatedAt).catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [dumpUpdatedAt]);

    const tagEntries = useMemo(() => {
        const out: { id: string; registry: string; tagId: string }[] = [];
        const tags = snapshot?.tags ?? {};
        for (const [registry, entries] of Object.entries(tags)) {
            for (const tagId of Object.keys(entries ?? {})) {
                out.push({ id: `${registry}:${tagId}`, registry, tagId });
            }
        }
        return out;
    }, [snapshot]);

    const normalizedQuery = query.trim();
    const items = snapshot?.items ?? [];
    const blocks = snapshot?.blocks ?? [];
    const fluids = snapshot?.fluids ?? [];
    const recipeTypes = snapshot?.recipeTypes ?? [];
    const recipes = snapshot?.recipes ?? [];

    const idEntries = useMemo<IdEntry[]>(() => {
        const out: IdEntry[] = [];
        for (const id of items) {
            out.push({ id, name: nameFromId(id), type: "item" });
        }
        for (const id of blocks) {
            out.push({ id, name: nameFromId(id), type: "block" });
        }
        for (const id of fluids) {
            out.push({ id, name: nameFromId(id), type: "fluid" });
        }
        for (const id of recipeTypes) {
            out.push({ id, name: nameFromId(id), type: "recipeType" });
        }
        for (const tag of tagEntries) {
            const tagId = `#${tag.tagId}`;
            out.push({ id: tagId, name: nameFromId(tagId), type: `tag:${tag.registry}` });
        }
        return out;
    }, [items, blocks, fluids, recipeTypes, tagEntries]);

    const idMatches = normalizedQuery
        ? matchSorter(idEntries, normalizedQuery, { keys: ["id", "name", "type"] }).filter(
              (entry) =>
                  entry.id.toLowerCase().includes(normalizedQuery.toLowerCase()) ||
                  entry.name.toLowerCase().includes(normalizedQuery.toLowerCase()) ||
                  entry.type.toLowerCase().includes(normalizedQuery.toLowerCase()),
          )
        : idEntries;

    const recipeKeys = useMemo(() => {
        const keys = ["id"];
        if (includeInputs) keys.push("inputs");
        if (includeOutputs) keys.push("outputs");
        return keys;
    }, [includeInputs, includeOutputs]);

    const recipeMatches = normalizedQuery
        ? matchSorter(recipes, normalizedQuery, { keys: recipeKeys }).filter((recipe) => {
              const needle = normalizedQuery.toLowerCase();
              const hay = [
                  recipe.id ?? "",
                  ...(includeInputs ? recipe.inputs ?? [] : []),
                  ...(includeOutputs ? recipe.outputs ?? [] : []),
              ]
                  .join(" ")
                  .toLowerCase();
              return hay.includes(needle);
          })
        : recipes;

    async function runCommand(endpoint: string, body?: Record<string, unknown>) {
        setCommandStatus(null);
        try {
            const res = await fetchJson<{ ok: boolean; message?: string; data?: ApiSettings }>(
                endpoint,
                body
                    ? {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify(body),
                      }
                    : { method: "POST" },
            );
            if (res.data) {
                setSettings(res.data);
                setInstanceInput(res.data.instancePath ?? "");
            }
            setCommandStatus(res.message ?? (res.ok ? "OK" : "Failed"));
            setBackendOnline(true);
            const refreshed = await fetchJson<ApiSettings>("/api/settings");
            setSettings(refreshed);
            setInstanceInput(refreshed.instancePath ?? "");
            if (endpoint.includes("extract_dump")) {
                const dump = await fetchJson<ApiDumpResponse>("/api/dump");
                setSnapshot(dump.snapshot);
                setDumpUpdatedAt(dump.updatedAt);
            }
            if (endpoint.includes("check")) {
                const err = await fetchJson<ApiErrorsResponse>("/api/errors");
                setErrors(err.errors);
                setErrorsUpdatedAt(err.updatedAt);
            }
        } catch (err: any) {
            setCommandStatus(err?.message ?? "Command failed");
            setBackendOnline(false);
        }
    }

    return (
        <div className="app">
            {!backendOnline && (
                <div className="offline-overlay">
                    <div className="offline-card">
                        <h2>Backend offline</h2>
                        <p>Reconnect the server to refresh dumps and errors.</p>
                    </div>
                </div>
            )}
            <header className="hero">
                <div className="hero-text">
                    <p className="eyebrow">KubeJS Offline Runner</p>
                    <h1>Search the runtime snapshot and validate scripts fast.</h1>
                    <p className="subtitle">
                        All search happens in the browser. The backend only refreshes dumps and
                        validation errors.
                    </p>
                </div>
                <div className="hero-card">
                    <div className="field">
                        <label>Instance path</label>
                        <input
                            type="text"
                            className="input"
                            value={instanceInput}
                            onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                setInstanceInput(e.target.value)
                            }
                            placeholder="G:\..."
                        />
                    </div>
                    <div className="actions">
                        <button
                            className="primary"
                            onClick={() =>
                                runCommand("/api/command/select", { instancePath: instanceInput })
                            }
                        >
                            Select Instance
                        </button>
                        <button onClick={() => runCommand("/api/command/install_dump_script")}>
                            Install Dump Script
                        </button>
                        <button onClick={() => runCommand("/api/command/extract_dump")}>
                            Extract Dump
                        </button>
                        <button onClick={() => runCommand("/api/command/check")}>Check Scripts</button>
                    </div>
                    {commandStatus && <div className="status">{commandStatus}</div>}
                    <div className="meta">
                        <span>Snapshot: {settings.snapshotPath ?? "not set"}</span>
                        <span>Log: {settings.logPath ?? "not set"}</span>
                    </div>
                </div>
            </header>

            <section className="search-panel">
                <div className="search-header">
                    <div className="field">
                        <label>Search IDs</label>
                        <input
                            type="text"
                            className="input"
                            value={query}
                            onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
                            placeholder="iron, create:, #forge:ingots"
                        />
                    </div>
                    <div className="toggles">
                        <label className="toggle">
                            <Checkbox
                                checked={includeInputs}
                                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                    setIncludeInputs(e.target.checked)
                                }
                            />
                            Include ingredients
                        </label>
                        <label className="toggle">
                            <Checkbox
                                checked={includeOutputs}
                                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                    setIncludeOutputs(e.target.checked)
                                }
                            />
                            Include outputs
                        </label>
                    </div>
                </div>

                <div className="results">
                    <IdCard
                        total={idEntries.length}
                        matches={idMatches}
                        showAll={showAllIds}
                        onToggleShowAll={() => setShowAllIds((prev) => !prev)}
                    />
                    <RecipeGrid
                        recipes={recipeMatches}
                        total={recipes.length}
                        showAll={showAllRecipes}
                        onToggleShowAll={() => setShowAllRecipes((prev) => !prev)}
                    />
                </div>
            </section>

            <section className="errors-panel">
                <div className="panel-header">
                    <h2>Offline Runner Errors</h2>
                    <span>Updated {errorsUpdatedAt ?? "never"}</span>
                </div>
                {errors.length === 0 ? (
                    <div className="empty">No errors reported.</div>
                ) : (
                    <ul className="error-list">
                        {errors.map((err, index) => (
                            <li key={`${err.type}-${index}`}>
                                <div className="error-title">{err.type}</div>
                                <div className="error-message">{err.message}</div>
                                {err.file && (
                                    <div className="error-meta">
                                        {err.file}
                                        {err.line ? `:${err.line}` : ""}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

function IdCard(props: {
    total: number;
    matches: IdEntry[];
    showAll: boolean;
    onToggleShowAll: () => void;
}) {
    const shown = props.showAll ? props.matches : props.matches.slice(0, 5);
    return (
        <div className="result-card wide">
            <div className="result-header">
                <h3>ItemIds, Tags, Blocks, ...</h3>
                <span>
                    {props.matches.length} / {props.total}
                </span>
            </div>
            {shown.length === 0 ? (
                <div className="empty-light">No matches.</div>
            ) : (
                <>
                    <table className="id-table">
                        <thead>
                            <tr>
                                <th>Id</th>
                                <th>Name</th>
                                <th>Type</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((entry) => (
                                <tr key={`${entry.type}:${entry.id}`}>
                                    <td>{entry.id}</td>
                                    <td>{entry.name}</td>
                                    <td>{entry.type}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {props.matches.length > 5 && (
                        <button className="ghost" onClick={props.onToggleShowAll}>
                            {props.showAll ? "Show less" : "Show all"}
                        </button>
                    )}
                </>
            )}
        </div>
    );
}

function RecipeGrid(props: {
    total: number;
    recipes: SnapshotRecipe[];
    showAll: boolean;
    onToggleShowAll: () => void;
}) {
    const shown = props.showAll ? props.recipes : props.recipes.slice(0, 9);
    return (
        <div className="recipe-section">
            <div className="result-header">
                <h3>Recipes</h3>
                <span>
                    {props.recipes.length} / {props.total}
                </span>
            </div>
            {shown.length === 0 ? (
                <div className="empty-light">No matches.</div>
            ) : (
                <>
                    <div className="recipe-grid">
                        {shown.map((recipe) => (
                            <div className="recipe-card" key={recipe.id}>
                                <div className="recipe-id">{recipe.id}</div>
                                <div className="recipe-type">{recipe.type ?? "unknown"}</div>
                                <div className="recipe-block">
                                    <h4>Inputs</h4>
                                    <ul>
                                        {(recipe.inputs ?? []).map((input) => {
                                            const entry = parseStack(input);
                                            return (
                                            <li key={`in-${input}`}>
                                                {entry.qty}x {entry.id}
                                                {entry.chance !== 1 ? ` (${Math.round(entry.chance * 100)}%)` : ""}
                                            </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                                <div className="recipe-block">
                                    <h4>Outputs</h4>
                                    <ul>
                                        {(recipe.outputs ?? []).map((output) => {
                                            const entry = parseStack(output);
                                            return (
                                            <li key={`out-${output}`}>
                                                {entry.qty}x {entry.id}
                                                {entry.chance !== 1 ? ` (${Math.round(entry.chance * 100)}%)` : ""}
                                            </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            </div>
                        ))}
                    </div>
                    {props.recipes.length > 9 && (
                        <button className="ghost" onClick={props.onToggleShowAll}>
                            {props.showAll ? "Show less" : "Show all"}
                        </button>
                    )}
                </>
            )}
        </div>
    );
}

export default App;
