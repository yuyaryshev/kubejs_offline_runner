import express from "express";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import chokidar from "chokidar";
import { extractDump, checkScripts, installDumpScript, loadRuntime, saveRuntime, selectInstance } from "./actions.js";
import { loadSettings, updateSettings } from "./settings.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

const state = loadRuntime();
let settings = loadSettings();

function touchErrors() {
    state.errorsUpdatedAt = new Date().toISOString();
    saveRuntime(state);
}

function touchDump() {
    state.dumpUpdatedAt = new Date().toISOString();
    saveRuntime(state);
}

function ensureSnapshotLoaded() {
    if (!settings.snapshotPath || !settings.logPath) {
        return;
    }
    try {
        readFileSync(settings.snapshotPath, "utf8");
    } catch {
        const result = extractDump(settings, state);
        if (result.ok) {
            touchDump();
        }
    }
}

async function waitForChange(current: string | undefined, since?: string) {
    const sinceTime = since ? Date.parse(since) : 0;
    const start = Date.now();

    while (Date.now() - start < 5000) {
        const now = current ? Date.parse(current) : 0;
        if (now > sinceTime) {
            return current;
        }
        await new Promise((r) => setTimeout(r, 250));
    }

    return current;
}

app.get("/api/settings", (_req, res) => {
    res.json(settings);
});

app.get("/api/errors", (_req, res) => {
    res.json({ errors: state.errors, updatedAt: state.errorsUpdatedAt });
});

app.get("/api/errors_wait", async (req, res) => {
    const since = typeof req.query.since === "string" ? req.query.since : undefined;
    const changedAt = await waitForChange(state.errorsUpdatedAt, since);
    res.json({ updatedAt: changedAt });
});

app.get("/api/dump", (_req, res) => {
    if (!settings.snapshotPath) {
        res.json({ snapshot: null, updatedAt: state.dumpUpdatedAt });
        return;
    }
    try {
        ensureSnapshotLoaded();
        const text = readFileSync(settings.snapshotPath, "utf8");
        res.json({ snapshot: JSON.parse(text), updatedAt: state.dumpUpdatedAt });
    } catch {
        res.json({ snapshot: null, updatedAt: state.dumpUpdatedAt });
    }
});

app.get("/api/dump_wait", async (req, res) => {
    const since = typeof req.query.since === "string" ? req.query.since : undefined;
    const changedAt = await waitForChange(state.dumpUpdatedAt, since);
    res.json({ updatedAt: changedAt });
});

app.post("/api/command/select", (req, res) => {
    const instancePath = req.body?.instancePath as string | undefined;
    if (!instancePath) {
        res.status(400).json({ ok: false, message: "instancePath is required." });
        return;
    }
    const result = selectInstance(instancePath);
    settings = loadSettings();
    res.json(result);
});

app.post("/api/command/install_dump_script", (_req, res) => {
    const result = installDumpScript(settings);
    res.json(result);
});

app.post("/api/command/extract_dump", (_req, res) => {
    const result = extractDump(settings, state);
    if (result.ok) {
        touchDump();
    }
    res.json(result);
});

app.post("/api/command/check", (_req, res) => {
    const result = checkScripts(settings, state);
    touchErrors();
    res.json(result);
});

function startWatchers() {
    if (!settings.instancePath) {
        return;
    }
    const kubejsPath = join(settings.instancePath, "kubejs");
    const logPath = settings.logPath ?? join(settings.instancePath, "logs", "latest.log");

    chokidar.watch(kubejsPath, { ignoreInitial: true }).on("all", () => {
        const result = checkScripts(settings, state);
        if (result.ok) {
            touchErrors();
        }
    });

    chokidar.watch(logPath, { ignoreInitial: true }).on("all", () => {
        const result = extractDump(settings, state);
        if (result.ok) {
            touchDump();
        }
    });
}

app.post("/api/command/reload_settings", (_req, res) => {
    settings = loadSettings();
    updateSettings(settings);
    res.json({ ok: true, data: settings });
});

const distPath = join(process.cwd(), "dist");
app.use(express.static(distPath));
app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(join(distPath, "index.html"));
});

export function startServer(port = 3777) {
    const server = app.listen(port, () => {
        const address = server.address();
        const actualPort = typeof address === "object" && address ? address.port : port;
        console.log(`kubejs_offline_runner server listening on ${actualPort}`);
    });
    startWatchers();
    return server;
}
