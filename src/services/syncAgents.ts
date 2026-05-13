import { randomUUID } from "node:crypto";
import type { SongRecord, SpotifyPlaylistTrack, TrackInfo, YoutubePlaylistItem } from "../types";
import type { SpotifyApi } from "../clients/spotifyApi";
import type { YoutubeApi } from "../clients/youtubeApi";
import { SongStore } from "../storage/songStore";
import { SongResolver } from "./songResolver";
import { error, info, warn, system, blank, logAdded, logRemoved } from "../utils/logger";
import { log } from "node:console";

export type SyncContext = {
	spotifyPlaylistId: string;
	youtubePlaylistId: string;
};

/**
 * Sync agent that reconciles playlist contents and storage.
 */
export class SyncAgent {
	private spotify: SpotifyApi;
	private youtube: YoutubeApi;
	private store: SongStore;
	private context: SyncContext;
	private resolver: SongResolver;
	public running: boolean;

	constructor(spotify: SpotifyApi, youtube: YoutubeApi, store: SongStore, context: SyncContext) {
		this.spotify = spotify;
		this.youtube = youtube;
		this.store = store;
		this.context = context;
		this.resolver = new SongResolver(spotify, youtube);
		this.running = false;
	}

	/**
	 * Reconcile additions and removals since last check.
	 * @returns Number of changes applied.
	 */
	async deltaSync(): Promise<number> {
		this.running = true;
		let spotifyTracks: SpotifyPlaylistTrack[] = [];
		let youtubeItems: YoutubePlaylistItem[] = [];
		blank();
		system("Fetching playlist data...");
		try {
			spotifyTracks = await this.spotify.getPlaylistTracks(this.context.spotifyPlaylistId);
			youtubeItems = await this.youtube.getPlaylistItems(this.context.youtubePlaylistId);
		} catch (err: Error | any) {
			if(err.message.includes("YTB_ERR_QUOTA_EXCEEDED")) {
				error("YouTube API quota exceeded. Skipping sync until next day.");
				this.running = false;
				return -1;
			}
			this.running = false;
			return 0;
		}
		system("Fetched", spotifyTracks.length, "Spotify tracks and", youtubeItems.length, "YouTube items");

		let songs = await this.store.loadAll();
		let spotifyIds = Array.from(spotifyTracks, (track) => track.id);
		let youtubeIds = Array.from(youtubeItems, (item) => item.videoId);

		const remaining: SongRecord[] = [];
		let removals = 0;

		blank();
		system("Reconciling playlist changes...");

		// Check for duplicates
		let removedDuplicates = [] as string[];
		for(const song of songs) {
			if(removedDuplicates.includes(song.id)) {
				continue;
			}

			if(song.spotifyId && spotifyIds.filter(id => id === song.spotifyId).length > 1) {
				let allDuplicates = songs.filter(s => s.spotifyId === song.spotifyId && s.id !== song.id);
				for(const duplicate of allDuplicates) {
					try {
						await this.removeFromSpotify(song.spotifyId);
					} catch (err) {
						error("SYNC/DELTA Failed to remove duplicate Spotify ID:", song.spotifyId, "-", err);
					}
					spotifyTracks = spotifyTracks.filter((track) => track.id !== song.spotifyId);
					spotifyIds = spotifyIds.filter((id) => id !== song.spotifyId);
					await this.store.remove(duplicate.id);
					logRemoved("spotify", duplicate.name, duplicate.artist, "DUPLICATE" + (removedDuplicates.length > 1 ? "N°" + (removedDuplicates.length + 1) : ""));
					removedDuplicates.push(duplicate.id);
					removals += 1;
				}
				
			}
			if(song.youtubeId && youtubeIds.filter(id => id === song.youtubeId).length > 1) {
				let allDuplicates = songs.filter(s => s.youtubeId === song.youtubeId && s.id !== song.id);
				for(const duplicate of allDuplicates) {
					try {
						await this.removeFromYoutube(song.youtubeId, youtubeItems);
					} catch (err) {
						error("SYNC/DELTA Failed to remove duplicate YouTube ID:", song.youtubeId, "-", err);
					}
					logRemoved("youtube", duplicate.name, duplicate.artist, "DUPLICATE" + (removedDuplicates.length > 1 ? "N°" + (removedDuplicates.length + 1) : ""));
					youtubeItems = youtubeItems.filter((item) => item.videoId !== song.youtubeId);
					youtubeIds = youtubeIds.filter((id) => id !== song.youtubeId);
					await this.store.remove(duplicate.id);
					removedDuplicates.push(duplicate.id);
					removals += 1;
				}
				continue;
			}
		}
		songs = songs.filter(song => !removedDuplicates.includes(song.id));


		for (const song of songs) {
			const spotifyMissing = song.spotifyId ? !spotifyIds.includes(song.spotifyId) : false;
			const youtubeMissing = song.youtubeId ? !youtubeIds.includes(song.youtubeId) : false;

			if (spotifyMissing && song.youtubeId) {
				try {
					await this.removeFromYoutube(song.youtubeId, youtubeItems);
				} catch (err) {
					error("SYNC/SPOTIFY Failed to remove from YouTube ID:", song.youtubeId, "-", err);
				}
				youtubeItems = youtubeItems.filter((item) => item.videoId !== song.youtubeId);
				await this.store.remove(song.id);
				removals += 1;
				logRemoved("youtube", song.name, song.artist, "REMOVED FROM SPOTIFY");
				continue;
			}

			if (youtubeMissing && song.spotifyId) {
				try {
					await this.removeFromSpotify(song.spotifyId);
				} catch (err) {
					error("SYNC/YOUTUBE Failed to remove from Spotify ID:", song.spotifyId, "-", err);
				}
				spotifyTracks = spotifyTracks.filter((track) => track.id !== song.spotifyId);
				await this.store.remove(song.id);
				removals += 1;
				logRemoved("spotify", song.name, song.artist, "REMOVED FROM YOUTUBE");
				continue;
			}

			remaining.push(song);
		}

		songs = remaining;

		let additions = 0;
		try {
			additions += await this.syncFromSpotify(spotifyTracks, songs, youtubeItems);
			additions += await this.syncFromYoutube(youtubeItems, songs, spotifyTracks);
		} catch (err) {
			error("SYNC/DELTA Error while syncing:", err);
		}

		this.running = false;
		return removals + additions;
	}

	private async syncFromSpotify(
		spotifyTracks: SpotifyPlaylistTrack[],
		songs: SongRecord[],
		youtubeItems: YoutubePlaylistItem[]
	): Promise<number> {
		let changes = 0;

		for (const track of spotifyTracks) {
			let record = this.store.findBySpotifyId(track.id, songs);
			if (!record) {
				record = this.createRecord({ name: track.name, artist: track.artist, spotifyId: track.id });
				songs.push(record);
			}

			if (record.youtubeId) {
				await this.ensureMetadata(record);
				const alreadyInPlaylist = youtubeItems.some((item) => item.videoId === record?.youtubeId);
				if (!alreadyInPlaylist) {
					try {
						await this.youtube.addVideoToPlaylist(this.context.youtubePlaylistId, record.youtubeId);
						changes += 1;
						await this.store.save(record);
						logAdded("youtube", record.name, record.artist, undefined);
					} catch (err) {
						error("SYNC/YOUTUBE Failed to add video ID:", record.youtubeId, "-", err);
					}
				}
				continue;
			}

			await this.resolver.resolveMissingIds(record);
			if (record.youtubeId) {
				try {
					await this.youtube.addVideoToPlaylist(this.context.youtubePlaylistId, record.youtubeId);
					changes += 1;
					await this.store.save(record);
					logAdded("youtube", record.name, record.artist, undefined);
				} catch (err) {
					error("SYNC/YOUTUBE Failed to add video ID:", record.youtubeId, "-", err);
				}
			}
		}

		return changes;
	}

	private async syncFromYoutube(
		youtubeItems: YoutubePlaylistItem[],
		songs: SongRecord[],
		spotifyTracks: SpotifyPlaylistTrack[]
	): Promise<number> {
		let changes = 0;

		for (const item of youtubeItems) {
			let record = this.store.findByYoutubeId(item.videoId, songs);
			if (!record) {
				const parsed = parseYoutubeTitle(item.title);
				const artist = item.channelTitle || parsed.artist;
				record = this.createRecord({ name: parsed.name, artist, youtubeId: item.videoId });
				songs.push(record);
			}

			if (record.spotifyId) {
				await this.ensureMetadata(record);
				const alreadyInPlaylist = spotifyTracks.some((track) => track.id === record?.spotifyId);
				if (!alreadyInPlaylist) {
					try {
						await this.spotify.addTrackToPlaylist(this.context.spotifyPlaylistId, record.spotifyId);
						changes += 1;
						await this.store.save(record);
						logAdded("spotify", record.name, record.artist, undefined);
					} catch (err) {
						error("SYNC/SPOTIFY Failed to add track ID:", record.spotifyId, "-", err);
					}
				}
				continue;
			} else {
				warn("SYNC/SPOTIFY - No Spotify ID found for", record.name, " - ", record.artist);
			}

			await this.resolver.resolveMissingIds(record);
			if (record.spotifyId) {
				try {
					await this.spotify.addTrackToPlaylist(this.context.spotifyPlaylistId, record.spotifyId);
					changes += 1;
					await this.store.save(record);
					logAdded("spotify", record.name, record.artist, undefined);
				} catch (err) {
					error("SYNC/SPOTIFY Failed to add track ID:", record.spotifyId, "-", err);
				}
			}
		}

		return changes;
	}

	private createRecord(input: { name: string; artist: string; spotifyId?: string; youtubeId?: string }): SongRecord {
		const now = new Date().toISOString();
		return {
			id: randomUUID(),
			name: input.name,
			artist: input.artist,
			spotifyId: input.spotifyId,
			youtubeId: input.youtubeId,
			createdAt: now,
			updatedAt: now
		};
	}

	private async removeFromSpotify(spotifyId: string): Promise<void> {
		await this.spotify.removeTrackFromPlaylist(this.context.spotifyPlaylistId, spotifyId);
	}

	private async removeFromYoutube(youtubeId: string, youtubeItems: YoutubePlaylistItem[]): Promise<void> {
		const item = youtubeItems.find((candidate) => candidate.videoId === youtubeId);
		if (!item) {
			error("SYNC/YOUTUBE - Could not find playlist item for video ID", youtubeId);
			return;
		}
		await this.youtube.removeVideoFromPlaylist(item.playlistItemId);
	}

	private async ensureMetadata(record: SongRecord): Promise<void> {
		if (record.name && record.artist) {
			return;
		}

		const info = await this.resolver.getTrackInfo(record);
		if (!info) {
			return;
		}

		record.name = record.name || info.name;
		record.artist = record.artist || info.artist;
		record.updatedAt = new Date().toISOString();
	}
}

/**
 * Parse a YouTube title into song name and artist.
 * @param title Raw YouTube video title.
 * @returns Parsed track info.
 */
export function parseYoutubeTitle(title: string): TrackInfo {
	const parts = title.split("-").map((part) => part.trim()).filter(Boolean);
	if (parts.length >= 2) {
		return { artist: parts[0], name: parts.slice(1).join("-") };
	}
	return { name: title.trim(), artist: "" };
}
