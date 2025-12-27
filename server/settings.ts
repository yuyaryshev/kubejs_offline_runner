import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface Settings {
    instancePath?: string;
    logPath?: string;
    snapshotPath?: string;
}

const SETTINGS_PATH = resolve(process.cwd(), "data", "settings.json");

export function getSettingsPath(): string {
    return SETTINGS_PATH;
}

export function loadSettings(): Settings {
    try {
        const text = readFileSync(SETTINGS_PATH, "utf8");
        return JSON.parse(text) as Settings;
    } catch {
        return {};
    }
}

export function saveSettings(settings: Settings) {
    mkdirSync(dirname(SETTINGS_PATH), { recursive: true });
    writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
}

export function updateSettings(partial: Partial<Settings>): Settings {
    const next = { ...loadSettings(), ...partial };
    saveSettings(next);
    return next;
}

export function withInstanceDefaults(settings: Settings, instancePath: string): Settings {
    const logPath = settings.logPath ?? join(instancePath, "logs", "latest.log");
    const snapshotPath =
        settings.snapshotPath ?? join(instancePath, "logs", "kubejs_snapshot.json");
    const legacySnapshotPath = join(process.cwd(), "data", "snapshot.json");
    if (!settings.snapshotPath && existsSync(legacySnapshotPath) && !existsSync(snapshotPath)) {
        try {
            mkdirSync(dirname(snapshotPath), { recursive: true });
            copyFileSync(legacySnapshotPath, snapshotPath);
        } catch {
            // ignore migration errors, leave snapshot to be regenerated.
        }
    }
    return {
        instancePath,
        logPath,
        snapshotPath,
    };
}
