import { extractDump, checkScripts, installDumpScript, loadRuntime, selectInstance } from "./actions.js";
import { loadSettings } from "./settings.js";
import { startServer } from "./server.js";

function parseArgs(argv: string[]) {
    const args: Record<string, string> = {};
    for (const arg of argv) {
        if (!arg.startsWith("--")) {
            continue;
        }
        const [key, value = ""] = arg.slice(2).split("=", 2);
        args[key] = value;
    }
    return args;
}

function printUsage() {
    console.log("Usage:");
    console.log("  node dist/server/cli.js select --instance=PATH");
    console.log("  node dist/server/cli.js install_dump_script");
    console.log("  node dist/server/cli.js extract_dump");
    console.log("  node dist/server/cli.js check");
    console.log("  node dist/server/cli.js watch [--port=3777]");
}

const [command, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);

if (!command) {
    printUsage();
    process.exit(1);
}

const settings = loadSettings();
const state = loadRuntime();

switch (command) {
    case "select": {
        const instancePath = args.instance;
        if (!instancePath) {
            console.error("Missing --instance=PATH");
            process.exit(1);
        }
        const result = selectInstance(instancePath);
        console.log(result.ok ? "Instance selected." : result.message);
        break;
    }
    case "install_dump_script": {
        const result = installDumpScript(settings);
        console.log(result.ok ? result.message : result.message);
        break;
    }
    case "extract_dump": {
        const result = extractDump(settings, state);
        if (result.ok) {
            console.log("Dump extracted.");
        } else {
            console.error(result.message);
        }
        break;
    }
    case "check": {
        const result = checkScripts(settings, state);
        console.log(result.ok ? result.message : result.message);
        break;
    }
    case "watch": {
        const port = args.port ? Number(args.port) : 3777;
        startServer(port);
        break;
    }
    default:
        printUsage();
        process.exit(1);
}
