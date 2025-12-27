import test from "node:test";
import { expectDeepEqual } from "ystd";
import { AddressInfo } from "node:net";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const originalCwd = process.cwd();
const tempRoot = mkdtempSync(join(tmpdir(), "kubejs-offline-"));
process.chdir(tempRoot);

const instancePath = join(tempRoot, "instance");
const kubejsRoot = join(instancePath, "kubejs");
const kubejsDir = join(kubejsRoot, "server_scripts");
const kubejsFolders = [
    "assets",
    "client_scripts",
    "config",
    "contentpacks",
    "data",
    "mixin_scripts",
    "server_scripts",
    "startup_scripts",
];
const logsDir = join(instancePath, "logs");
for (const folder of kubejsFolders) {
    mkdirSync(join(kubejsRoot, folder), { recursive: true });
}
mkdirSync(logsDir, { recursive: true });
writeFileSync(join(kubejsDir, "empty.js"), "/* empty */\n");

const snapshotPayload = {
    items: ["minecraft:stone"],
    blocks: ["minecraft:stone"],
    fluids: ["minecraft:water"],
    recipeTypes: ["minecraft:smelting"],
    recipes: [
        {
            id: "minecraft:stone",
            inputs: ["minecraft:cobblestone"],
            outputs: ["minecraft:stone"],
            type: "minecraft:smelting",
        },
    ],
    tags: {},
};

const dumpLine = `KUBEJS_OFFLINE_DUMP_START${JSON.stringify(snapshotPayload)}KUBEJS_OFFLINE_DUMP_END`;
writeFileSync(join(logsDir, "latest.log"), dumpLine + "\n");

const { startServer } = await import("../server.js");
const server = startServer(0);
const port = (server.address() as AddressInfo).port;

const base = `http://localhost:${port}`;

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${base}${path}`, init);
    const data = (await res.json()) as T;
    return data;
}

test("settings start empty", async () => {
    const settings = await fetchJson<Record<string, string>>("/api/settings");
    expectDeepEqual(settings, {});
});

test("select instance sets settings", async () => {
    const res = await fetchJson<{ ok: boolean; data: { instancePath?: string } }>(
        "/api/command/select",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ instancePath }),
        },
    );
    expectDeepEqual(res.ok, true);
    expectDeepEqual(res.data.instancePath, instancePath);
});

test("install dump script writes file", async () => {
    const res = await fetchJson<{ ok: boolean; message?: string }>("/api/command/install_dump_script", {
        method: "POST",
    });
    expectDeepEqual(res.ok, true);
    const content = readFileSync(join(kubejsDir, "offline_dump.js"), "utf8");
    expectDeepEqual(content.includes("KUBEJS_OFFLINE_DUMP_START"), true);
});

test("extract dump stores snapshot", async () => {
    const res = await fetchJson<{ ok: boolean; data?: unknown }>("/api/command/extract_dump", {
        method: "POST",
    });
    expectDeepEqual(res.ok, true);
    const snapshot = await fetchJson<{ snapshot: { items?: string[] } }>("/api/dump");
    expectDeepEqual(snapshot.snapshot.items?.[0], "minecraft:stone");
});

test("dump wait returns updated timestamp", async () => {
    const dump = await fetchJson<{ updatedAt?: string }>("/api/dump");
    const wait = await fetchJson<{ updatedAt?: string }>(
        `/api/dump_wait?since=${encodeURIComponent("1970-01-01T00:00:00.000Z")}`,
    );
    expectDeepEqual(typeof wait.updatedAt, "string");
    expectDeepEqual(wait.updatedAt, dump.updatedAt);
});

test("check returns no errors and updates errors endpoint", async () => {
    const res = await fetchJson<{ ok: boolean; message?: string }>("/api/command/check", {
        method: "POST",
    });
    expectDeepEqual(res.ok, true);
    const errors = await fetchJson<{ errors: unknown[] }>("/api/errors");
    expectDeepEqual(Array.isArray(errors.errors), true);
    expectDeepEqual(errors.errors.length, 0);
});

test("errors wait returns updated timestamp", async () => {
    const errors = await fetchJson<{ updatedAt?: string }>("/api/errors");
    const wait = await fetchJson<{ updatedAt?: string }>(
        `/api/errors_wait?since=${encodeURIComponent("1970-01-01T00:00:00.000Z")}`,
    );
    expectDeepEqual(typeof wait.updatedAt, "string");
    expectDeepEqual(wait.updatedAt, errors.updatedAt);
});

test("reload settings returns current settings", async () => {
    const res = await fetchJson<{ ok: boolean; data: { instancePath?: string } }>(
        "/api/command/reload_settings",
        { method: "POST" },
    );
    expectDeepEqual(res.ok, true);
    expectDeepEqual(res.data.instancePath, instancePath);
});

test("teardown", async () => {
    server.close();
    process.chdir(originalCwd);
    expectDeepEqual(true, true);
});
