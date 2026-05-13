import { createInterface } from "node:readline/promises";
import type { Config } from "../config";
import { important } from "../utils/logger";

const spotifyScopes = [
	"playlist-read-private",
	"playlist-read-collaborative",
	"playlist-modify-private",
	"playlist-modify-public",
	"user-library-read",
	"user-read-email"
];

const youtubeScopes = [
	"openid",
	"email",
	"profile",
	"https://www.googleapis.com/auth/youtube",
	"https://www.googleapis.com/auth/youtube.readonly"
];

/**
 * Request a Spotify refresh token via manual auth code paste.
 * @param config Spotify config values.
 * @returns Refresh token string.
 */
export async function fetchSpotifyRefreshToken(config: Config["spotify"]): Promise<string> {
	const params = new URLSearchParams({
		client_id: config.clientId,
		response_type: "code",
		redirect_uri: config.redirectUri,
		scope: spotifyScopes.join(" "),
		show_dialog: "true"
	});
	const authUrl = `https://accounts.spotify.com/authorize?${params}`;

	const code = await promptForCode("Spotify", authUrl);
	const tokenParams = new URLSearchParams({
		grant_type: "authorization_code",
		code,
		redirect_uri: config.redirectUri
	});

	const auth = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
	const res = await fetch("https://accounts.spotify.com/api/token", {
		method: "POST",
		headers: {
			Authorization: `Basic ${auth}`,
			"Content-Type": "application/x-www-form-urlencoded"
		},
		body: tokenParams
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`Spotify token error ${res.status}: ${text}`);
	}

	const data = (await res.json()) as { refresh_token?: string };
	if (!data.refresh_token) {
		throw new Error("Spotify did not return a refresh token. Check app user access and scopes.");
	}

	return data.refresh_token;
}

/**
 * Request a YouTube refresh token via manual auth code paste.
 * @param config YouTube config values.
 * @returns Refresh token string.
 */
export async function fetchYoutubeRefreshToken(config: Config["youtube"]): Promise<string> {
	const params = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.redirectUri,
		response_type: "code",
		access_type: "offline",
		prompt: "consent",
		scope: youtubeScopes.join(" ")
	});
	const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;

	const code = await promptForCode("YouTube", authUrl);
	const tokenParams = new URLSearchParams({
		code,
		client_id: config.clientId,
		client_secret: config.clientSecret,
		redirect_uri: config.redirectUri,
		grant_type: "authorization_code"
	});

	const res = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: tokenParams
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`YouTube token error ${res.status}: ${text}`);
	}

	const data = (await res.json()) as { refresh_token?: string };
	if (!data.refresh_token) {
		throw new Error("YouTube did not return a refresh token. Ensure prompt=consent and test user access.");
	}

	return data.refresh_token;
}

async function promptForCode(provider: string, authUrl: string): Promise<string> {
	if (!process.stdin.isTTY) {
		throw new Error(`${provider} auth requires a TTY to paste the auth code.`);
	}

	important(`========== ${provider.toUpperCase()} AUTHENTICATION REQUIRED ==========`);
	important(authUrl);
	important("1. Open the above URL in any browser.");
	important("2. Log in and authorize the app.");
	important("3. Copy the full redirect URL or just the code parameter.");
	important("4. Paste it here and press Enter.\n");

	const rl = createInterface({ input: process.stdin, output: process.stdout });
	const answer = await rl.question("> Url or code: ");
	rl.close();

	const code = extractCode(answer);
	if (!code) {
		throw new Error(`${provider} auth code was empty.`);
	}
	return code;
}

function extractCode(input: string): string {
	const trimmed = input.trim();
	if (!trimmed) {
		return "";
	}

	try {
		const url = new URL(trimmed);
		return url.searchParams.get("code") ?? "";
	} catch {
		return trimmed;
	}
}
