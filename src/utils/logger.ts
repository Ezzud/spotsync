import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { inspect } from "node:util";
import moment from "moment";

export type LogLevel = "success" | "info" | "warn" | "error" | "gray" | "green_background_white_text" | "red_background_white_text" | "purple";

const colors: Record<LogLevel, string> = {
  success: "\u001b[32m",
  info: "\u001b[36m",
  warn: "\u001b[33m",
  error: "\u001b[31m",
  gray: "\u001b[90m",
  purple: "\u001b[35m",
  green_background_white_text: "\u001b[42m\u001b[37m",
  red_background_white_text: "\u001b[41m\u001b[37m"
};
const resetColor = "\u001b[0m";

export function important(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.purple}░░${resetColor}`, ...args);
  log("info", ...args);
}

export function system(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.info}░░${resetColor}`, ...args);
  log("info", ...args);
}

export function blank(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(``);
}

export function platformInfo(platform: string, ...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  const date = `${colors.gray}${now}${resetColor}`;
  const platformFormat = platform === "spotify" ? `${colors.green_background_white_text} SPOTIFY ${resetColor}` : `${colors.red_background_white_text} YOUTUBE ${resetColor}`;
  console.log(`${date} ${platformFormat}`, ...args);
  log("info", `${platform.toUpperCase()} -`, ...args);
}

export function logAdded(from: string, songName: string, songArtist: string, why: string | undefined): void {
  const now = moment().format("hh:mm:ss");
  const date = `${colors.gray}${now}${resetColor}`;
  const fromFormat = from === "spotify" ? `${colors.green_background_white_text} SPOTIFY ${resetColor}` : `${colors.red_background_white_text} YOUTUBE ${resetColor}`;
  console.log(`${date} ${fromFormat} ${colors.success}+${resetColor}`, songName, " - ", songArtist, why ? `(${why})` : "");
  log("success", `ADDED ${from === "spotify" ? "from Spotify" : "from YouTube"}: ${songName} - ${songArtist}`);
}

export function logRemoved(from: string, songName: string, songArtist: string, why: string | undefined): void {
  const now = moment().format("hh:mm:ss");
  const date = `${colors.gray}${now}${resetColor}`;
  const fromFormat = from === "spotify" ? `${colors.green_background_white_text} SPOTIFY ${resetColor}` : `${colors.red_background_white_text} YOUTUBE ${resetColor}`;
  console.log(`${date} ${fromFormat} ${colors.error}-${resetColor}`, songName, " - ", songArtist, why ? `(${why})` : "");
  log("error", `REMOVED ${from === "spotify" ? "from Spotify" : "from YouTube"}: ${songName} - ${songArtist}`);
}

/**
 * Write a log entry to file only.
 * @param level Log severity.
 * @param args Data to write.
 */
export function log(level: LogLevel, ...args: unknown[]): void {
  const now = new Date();
  const line = buildLine(level, now, args);
  void writeLogLine(now, line);
}

/**
 * Log a success message to console and file.
 * @param args Data to log.
 */
export function success(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.success}░░${resetColor}`, ...args);
  log("success", ...args);
}

/**
 * Log an info message to console and file.
 * @param args Data to log.
 */
export function info(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.info}░░${resetColor}`, ...args);
  log("info", ...args);
}

/**
 * Log a warning to console and file.
 * @param args Data to log.
 */
export function warn(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.warn}░░${resetColor}`, ...args);
  log("warn", ...args);
}

/**
 * Log an error to console and file.
 * @param args Data to log.
 */
export function error(...args: unknown[]): void {
  const now = moment().format("hh:mm:ss");
  console.log(`${colors.gray}${now}${resetColor} ${colors.error}░░${resetColor}`, ...args);
  log("error", ...args);
}

async function writeLogLine(now: Date, line: string): Promise<void> {
  const year = String(now.getFullYear());
  const day = String(now.getDate()).padStart(2, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const dir = join(process.cwd(), "logs", year);
  const fileName = `${day}-${month}.log`;
  const filePath = join(dir, fileName);

  try {
    await mkdir(dir, { recursive: true });
    await appendFile(filePath, `${line}\n`, "utf-8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${colors.error}[logger] file write failed: ${message}${resetColor}`);
  }
}

function colorize(level: LogLevel, line: string): string {
  return `${colors[level]}${line}${resetColor}`;
}

function formatArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") {
        return arg;
      }
      return inspect(arg, { depth: 4, colors: false, compact: true });
    })
    .join(" ");
}

function buildLine(level: LogLevel, now: Date, args: unknown[]): string {
  const ts = moment(now).format("hh:mm:ss");
  const body = formatArgs(args);
  return `[${ts}] ${level.toUpperCase()} ${body}`;
}
