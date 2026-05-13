import type { SpotifyPlaylistTrack, TrackInfo } from "../types";
import { error, platformInfo } from "../utils/logger";

export type SpotifyConfig = {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
};

type TokenCache = {
	accessToken: string;
	expiresAt: number;
};

/**
 * Spotify Web API client with refresh-token auth.
 */
export class SpotifyApi {
	private config: SpotifyConfig;
	private tokenCache: TokenCache | null = null;

	constructor(config: SpotifyConfig) {
		this.config = config;
	}


	/**
	 * Debug: Print the current token's user id.
	 */
	async displayUserInfo(): Promise<void> {
		const token = await this.getAccessToken();
		const res = await fetch("https://api.spotify.com/v1/me", {
			headers: { Authorization: `Bearer ${token}` }
		});
		if (!res.ok) {
			const text = await res.text();
			error("(Spotify/Me)", res.status, text);
			return;
		}
		const data = await res.json();

		platformInfo("spotify", "Connected as", data.display_name || "Unknown User", `(${data.id})`);
	}

	/**
	 * Fetch playlist metadata to check access/permissions.
	 * @param playlistId Spotify playlist ID.
	 * @returns Playlist info (id, name, owner, etc.)
	 */
	async getPlaylistInfo(playlistId: string): Promise<any> {
		const url = `https://api.spotify.com/v1/playlists/${playlistId}`;
		return this.request<any>(url);
	}

	/**
	 * Fetch all tracks from a Spotify playlist.
	 * @param playlistId Spotify playlist ID.
	 * @returns Playlist tracks with IDs and metadata.
	 */
	async getPlaylistTracks(playlistId: string): Promise<SpotifyPlaylistTrack[]> {
		// First, check playlist info to verify access/permissions
		try {
			const playlistInfo = await this.getPlaylistInfo(playlistId);
			playlistInfo && playlistInfo.id;
		} catch (e) {
			error("(Spotify/PlaylistInfo)", playlistId, e);
			throw new Error("Failed to access playlist info. Check permissions.");
		}


		const tracks: SpotifyPlaylistTrack[] = [];
		let offset = 0;

		while (true) {
			const params = new URLSearchParams({
				limit: "50",
				offset: String(offset)
			});
			const url = `https://api.spotify.com/v1/playlists/${playlistId}/items?${params}`;
			const data = await this.request<{
				items: Array<{ item: { id: string; name: string; artists: Array<{ name: string }> } | null }>;
				total: number;
			}>(url);

			for (const item of data.items) {
				if (!item.item?.id) {
					continue;
				}
				tracks.push({
					id: item.item.id,
					name: item.item.name,
					artist: item.item.artists?.[0]?.name ?? ""
				});
			}

			offset += data.items.length;
			if (offset >= data.total) {
				break;
			}
		}
		return tracks;
	}

	/**
	 * Search Spotify for a track.
	 * @param info Track info to search with.
	 * @returns Spotify track ID if found.
	 */
	async searchTrack(info: TrackInfo): Promise<string | null> {
		const query = `track:${info.name} artist:${info.artist}`;
		const params = new URLSearchParams({
			q: query,
			type: "track",
			limit: "1"
		});
		const url = `https://api.spotify.com/v1/search?${params}`;
		const data = await this.request<{ tracks: { items: Array<{ id: string }> } }>(url);
		return data.tracks.items[0]?.id ?? null;
	}

	/**
	 * Fetch a track by its Spotify ID.
	 * @param trackId Spotify track ID.
	 * @returns Track info or null.
	 */
	async getTrack(trackId: string): Promise<TrackInfo | null> {
		const url = `https://api.spotify.com/v1/tracks/${trackId}`;
		const data = await this.request<{ name: string; artists: Array<{ name: string }> }>(url);
		return {
			name: data.name,
			artist: data.artists?.[0]?.name ?? ""
		};
	}

	/**
	 * Add a track to a Spotify playlist.
	 * @param playlistId Spotify playlist ID.
	 * @param trackId Spotify track ID.
	 */
	async addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
		const url = `https://api.spotify.com/v1/playlists/${playlistId}/items`;
		await this.request(url, {
			method: "POST",
			body: JSON.stringify({ uris: [`spotify:track:${trackId}`] })
		});
	}

	/**
	 * Remove a track from a Spotify playlist.
	 * @param playlistId Spotify playlist ID.
	 * @param trackId Spotify track ID.
	 */
	async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
		const url = `https://api.spotify.com/v1/playlists/${playlistId}/items`;
		await this.request(url, {
			method: "DELETE",
			body: JSON.stringify({ items: [{ uri: `spotify:track:${trackId}` }] })
		});
	}

	private async request<T>(url: string, init?: RequestInit): Promise<T> {
		const token = await this.getAccessToken();
		const method = init?.method ?? "GET";
		const res = await fetch(url, {
			...init,
			headers: {
				"Authorization": `Bearer ${token}`,
				"Content-Type": "application/json",
				...(init?.headers ?? {})
			}
		});

		if (!res.ok) {
			const text = await res.text();
			error("(Spotify/Request)", method, url, res.status, text);
			throw new Error(`Spotify API error ${res.status}`);
		}

		return (await res.json()) as T;
	}

	private async getAccessToken(): Promise<string> {
		const now = Date.now();
		if (this.tokenCache && now < this.tokenCache.expiresAt) {
			return this.tokenCache.accessToken;
		}

		const body = new URLSearchParams({
			grant_type: "refresh_token",
			refresh_token: this.config.refreshToken
		});

		const auth = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64");
		const res = await fetch("https://accounts.spotify.com/api/token", {
			method: "POST",
			headers: {
				Authorization: `Basic ${auth}`,
				"Content-Type": "application/x-www-form-urlencoded"
			},
			body
		});

		if (!res.ok) {
			const text = await res.text();
			error("(Spotify/Token)", res.status, text);
			throw new Error(`Spotify token error ${res.status}: ${text}`);
		}

		const data = (await res.json()) as { access_token: string; expires_in: number };
		this.tokenCache = {
			accessToken: data.access_token,
			expiresAt: now + (data.expires_in - 60) * 1000
		};
		return this.tokenCache.accessToken;
	}
}
