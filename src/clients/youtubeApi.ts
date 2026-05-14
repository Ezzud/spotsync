import { json } from "node:stream/consumers";
import type { TrackInfo, YoutubePlaylistItem } from "../types";
import { error, platformInfo } from "../utils/logger";

export type YoutubeConfig = {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
};

type TokenCache = {
	accessToken: string;
	expiresAt: number;
};

/**
 * YouTube Data API client with refresh-token auth.
 */
export class YoutubeApi {
	private config: YoutubeConfig;
	private tokenCache: TokenCache | null = null;

	constructor(config: YoutubeConfig) {
		this.config = config;
	}

	async displayUserInfo(): Promise<void> {
		const token = await this.getAccessToken();
		const res = await fetch("https://www.googleapis.com/oauth2/v1/userinfo?alt=json", {
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json"
			}
		});
		if (!res.ok) {
			const text = await res.text();
			error("(YouTube/UserInfo)", res.status, text);
			return;
		}
		const data = await res.json();
		const name = data.name || "Unknown User";
		const id = data.id || "Unknown ID";
		platformInfo("youtube", `Connected as ${name || "Unknown User"} (${id})`);
	}

	/**
	 * Fetch all playlist items for a YouTube playlist.
	 * @param playlistId YouTube playlist ID.
	 * @returns Playlist items with IDs and metadata.
	 */
	async getPlaylistItems(playlistId: string): Promise<YoutubePlaylistItem[]> {
		const items: YoutubePlaylistItem[] = [];
		let pageToken: string | undefined;

		while (true) {
			const params = new URLSearchParams({
				part: "snippet,contentDetails",
				maxResults: "50",
				playlistId
			});
			if (pageToken) {
				params.set("pageToken", pageToken);
			}

			const url = `https://www.googleapis.com/youtube/v3/playlistItems?${params}`;
			let data = null;
			try {
				data = await this.request<{
					items: Array<{ id: string; snippet: { title: string; videoOwnerChannelTitle: string }; contentDetails: { videoId: string } }>;
					nextPageToken?: string;
				}>(url);
			} catch (err) {
				throw new Error(`Failed to fetch YouTube playlist items: ${(err as Error).message}`, { cause: err });
			}

			for (const item of data.items) {
				items.push({
					playlistItemId: item.id,
					videoId: item.contentDetails.videoId,
					title: item.snippet.title,
					channelTitle: item.snippet.videoOwnerChannelTitle
				});
			}

			if (!data.nextPageToken) {
				break;
			}
			pageToken = data.nextPageToken;
		}
		return items;
	}

	/**
	 * Search YouTube for a video.
	 * @param info Track info to search with.
	 * @returns YouTube video ID if found.
	 */
	async searchVideo(info: TrackInfo): Promise<string | null> {
		const query = `${info.name} ${info.artist}`.trim();
		const params = new URLSearchParams({
			part: "snippet",
			type: "video",
			maxResults: "1",
			q: query
		});
		const url = `https://www.googleapis.com/youtube/v3/search?${params}`;
		const data = await this.request<{ items: Array<{ id: { videoId?: string } }> }>(url);
		return data.items[0]?.id?.videoId ?? null;
	}

	/**
	 * Fetch a video's snippet by ID.
	 * @param videoId YouTube video ID.
	 * @returns Track info parsed from the title.
	 */
	async getVideoById(videoId: string): Promise<TrackInfo | null> {
		const params = new URLSearchParams({
			part: "snippet",
			id: videoId
		});
		const url = `https://www.googleapis.com/youtube/v3/videos?${params}`;
		const data = await this.request<{ items: Array<{ snippet: { title: string; channelTitle: string } }> }>(url);
		const title = data.items[0]?.snippet?.title;
		const channelTitle = data.items[0]?.snippet?.channelTitle;
		if (!title) {
			return null;
		}

		return { name: title, artist: channelTitle ?? "" };
	}

	/**
	 * Add multiple videos to playlist in one request
	 * @param playlistId 
	 * @param videoIds 
	 */
	async addVideosToPlaylist(playlistId: string, videoIds: string[]): Promise<void> {
	}


	/**
	 * Add a video to a YouTube playlist.
	 * @param playlistId YouTube playlist ID.
	 * @param videoId YouTube video ID.
	 */
	async addVideoToPlaylist(playlistId: string, videoId: string): Promise<void> {
		const url = "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet";
		await this.request(url, {
			method: "POST",
			body: JSON.stringify({
				snippet: {
					playlistId,
					resourceId: {
						kind: "youtube#video",
						videoId
					}
				}
			})
		});
	}

	/**
	 * Remove a video from a YouTube playlist.
	 * @param playlistItemId YouTube playlist item ID.
	 */
	async removeVideoFromPlaylist(playlistItemId: string): Promise<void> {
		const params = new URLSearchParams({ id: playlistItemId });
		const url = `https://www.googleapis.com/youtube/v3/playlistItems?${params}`;
		await this.request(url, { method: "DELETE" });
	}

	private async request<T>(url: string, init?: RequestInit): Promise<T> {
		const token = await this.getAccessToken();
		const method = init?.method ?? "GET";
		const res = await fetch(url, {
			...init,
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
				...(init?.headers ?? {})
			}
		});

		if (!res.ok) {
			const text = await res.text();
			error("(YouTube/Request)", method, url, res.status);
			let jsonizedErrorText = null;
			try {
				jsonizedErrorText = JSON.parse(text);
			} catch {
				// Not JSON, ignore
			}
			let err_code = "YTB_ERR_UNKNOWN";
			let errors = jsonizedErrorText?.error?.errors;
			for(const err of errors ?? []) {
				if(err.reason === "quotaExceeded") {
					err_code = "YTB_ERR_QUOTA_EXCEEDED";
					break;
				}
			}
			throw new Error(`YouTube API error ${res.status}: ${jsonizedErrorText?.error?.message} (${err_code})`);
		}

		if (res.status === 204) {
			return {} as T;
		}

		return (await res.json()) as T;
	}

	private async getAccessToken(): Promise<string> {
		const now = Date.now();
		if (this.tokenCache && now < this.tokenCache.expiresAt) {
			return this.tokenCache.accessToken;
		}

		const body = new URLSearchParams({
			client_id: this.config.clientId,
			client_secret: this.config.clientSecret,
			refresh_token: this.config.refreshToken,
			grant_type: "refresh_token"
		});

		const res = await fetch("https://oauth2.googleapis.com/token", {
			method: "POST",
			headers: {
				"Content-Type": "application/x-www-form-urlencoded"
			},
			body
		});

		if (!res.ok) {
			const text = await res.text();
			error("(YouTube/Token)", res.status, text);
			throw new Error(`YouTube token error ${res.status}: ${text}`);
		}

		const data = (await res.json()) as { access_token: string; expires_in: number };
		this.tokenCache = {
			accessToken: data.access_token,
			expiresAt: now + (data.expires_in - 60) * 1000
		};

		return this.tokenCache.accessToken;
	}
}
