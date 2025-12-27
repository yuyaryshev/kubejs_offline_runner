import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { RunnerError } from "./kubejs_offline_runner/errors.js";

export interface LogState {
    path?: string;
    createdAtMs?: number;
    lastSize?: number;
    lastOffset?: number;
    lastTimestamp?: string;
    lastReloadAt?: string;
}

export interface DumpState {
    lastAttemptAt?: string;
    lastSuccessAt?: string;
    lastError?: string;
}

export interface RuntimeState {
    errors: RunnerError[];
    errorsUpdatedAt?: string;
    dumpUpdatedAt?: string;
    dump: DumpState;
    log: LogState;
    logErrors: string[];
}

const STATE_PATH = resolve(process.cwd(), "data", "state.json");

export function loadState(): RuntimeState {
    try {
        const text = readFileSync(STATE_PATH, "utf8");
        const parsed = JSON.parse(text) as RuntimeState;
        return {
            errors: parsed.errors ?? [],
            errorsUpdatedAt: parsed.errorsUpdatedAt,
            dumpUpdatedAt: parsed.dumpUpdatedAt,
            dump: parsed.dump ?? {},
            log: parsed.log ?? {},
            logErrors: parsed.logErrors ?? [],
        };
    } catch {
        return {
            errors: [],
            dump: {},
            log: {},
            logErrors: [],
        };
    }
}

export function saveState(state: RuntimeState) {
    mkdirSync(dirname(STATE_PATH), { recursive: true });
    writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}
