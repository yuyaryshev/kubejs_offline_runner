import { readFileSync, statSync } from "node:fs";
import { LogState } from "./state.js";

export interface LogReadResult {
    lines: string[];
    logState: LogState;
    sawReload: boolean;
    kubejsErrors: string[];
    dumpErrorLines: string[];
    dumpSeen: boolean;
}

const TIMESTAMP_RE = /\b(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}|\d{2}:\d{2}:\d{2})\b/;

export function readLogDelta(logPath: string, prev: LogState): LogReadResult {
    let stat;
    try {
        stat = statSync(logPath);
    } catch {
        return {
            lines: [],
            logState: { ...prev, path: logPath },
            sawReload: false,
            kubejsErrors: [],
            dumpErrorLines: [],
            dumpSeen: false,
        };
    }

    const buffer = readFileSync(logPath);
    const totalSize = buffer.length;
    const startOffset = prev.lastOffset && totalSize >= prev.lastOffset ? prev.lastOffset : 0;
    const slice = buffer.subarray(startOffset);
    const text = slice.toString("utf8");
    const lines = text.split(/\r?\n/).filter((line) => line.length > 0);

    let lastTimestamp = prev.lastTimestamp;
    for (const line of lines) {
        const match = line.match(TIMESTAMP_RE);
        if (match) {
            lastTimestamp = match[1];
        }
    }

    const sawReload = lines.some((line) => /\b\/reload\b/i.test(line) || /Reloading/i.test(line));
    const kubejsErrors = lines.filter(
        (line) => /kubejs/i.test(line) && /error|exception/i.test(line),
    );
    const dumpErrorLines = lines.filter((line) => /Offline dump failed/i.test(line));
    const dumpSeen = lines.some((line) => line.includes("KUBEJS_OFFLINE_DUMP_START"));

    return {
        lines,
        logState: {
            path: logPath,
            createdAtMs: stat.ctimeMs,
            lastSize: totalSize,
            lastOffset: totalSize,
            lastTimestamp,
            lastReloadAt: sawReload ? lastTimestamp : prev.lastReloadAt,
        },
        sawReload,
        kubejsErrors,
        dumpErrorLines,
        dumpSeen,
    };
}
