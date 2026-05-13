import type { SongRecord, TrackInfo } from "../types";
import type { SpotifyApi } from "../clients/spotifyApi";
import type { YoutubeApi } from "../clients/youtubeApi";
import { readJson, writeJson } from "../storage/jsonStore";
import { join } from "node:path";

/**
 * Resolve missing IDs between Spotify and YouTube.
 */

export class SongResolver {
	private spotify: SpotifyApi;
	private youtube: YoutubeApi;
	private cache: Map<string, SongRecord>;
	private cachePath: string;

	constructor(spotify: SpotifyApi, youtube: YoutubeApi) {
		this.spotify = spotify;
		this.youtube = youtube;
		this.cachePath = join(process.cwd(), "data", "songCache", "cache.json");
		this.cache = new Map();
		void this.loadCache();
	}

	private async loadCache() {
		const obj = await readJson<Record<string, SongRecord>>(this.cachePath, {});
		for (const [k, v] of Object.entries(obj)) {
			this.cache.set(k, v);
		}
	}

	private async saveCache() {
		const obj: Record<string, SongRecord> = {};
		for (const [k, v] of this.cache.entries()) {
			obj[k] = v;
		}
		await writeJson(this.cachePath, obj);
	}

	/**
	 * Fill missing IDs for a record using song info.
	 * @param record Song record to update.
	 * @returns Updated record.
	 */
	async resolveMissingIds(record: SongRecord): Promise<SongRecord> {
		const cacheKey = `${record.name}::${record.artist}`;
		const cached = this.cache.get(cacheKey);
		if (cached && cached.spotifyId && cached.youtubeId) {
			record.spotifyId = record.spotifyId || cached.spotifyId;
			record.youtubeId = record.youtubeId || cached.youtubeId;
			record.updatedAt = new Date().toISOString();
			return record;
		}

		let updated = false;
		if (!record.spotifyId) {
			const spotifyId = await this.spotify.searchTrack({ name: record.name, artist: record.artist });
			if (spotifyId) {
				record.spotifyId = spotifyId;
				updated = true;
			}
		}

		if (!record.youtubeId) {
			const youtubeId = await this.youtube.searchVideo({ name: record.name, artist: record.artist });
			if (youtubeId) {
				record.youtubeId = youtubeId;
				updated = true;
			}
		}

		record.updatedAt = new Date().toISOString();
		// Store in cache and persist if updated
		this.cache.set(cacheKey, { ...record });
		if (updated) {
			await this.saveCache();
		}
		return record;
	}

	/**
	 * Fetch track info without searching if IDs exist.
	 * @param record Song record with IDs.
	 * @returns Best effort track info.
	 */
	async getTrackInfo(record: SongRecord): Promise<TrackInfo | null> {
		if (record.spotifyId) {
			return this.spotify.getTrack(record.spotifyId);
		}
		if (record.youtubeId) {
			return this.youtube.getVideoById(record.youtubeId);
		}
		return null;
	}
}
