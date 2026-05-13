import { join } from "node:path";
import { readJson, writeJson } from "./jsonStore";
import type { SongRecord } from "../types";

/**
 * Persist and query song mappings in JSON.
 */
export class SongStore {
  private filePath: string;

  constructor(filePath = join(process.cwd(), "data", "songs.json")) {
    this.filePath = filePath;
  }

  /**
   * Load all stored song records.
   * @returns Song records list.
   */
  async loadAll(): Promise<SongRecord[]> {
    return readJson<SongRecord[]>(this.filePath, []);
  }

  /**
   * Save the full list of songs.
   * @param songs Song records to store.
   */
  async saveAll(songs: SongRecord[]): Promise<void> {
    await writeJson(this.filePath, songs);
  }

  async save(song: SongRecord): Promise<void> {
    const songs = await this.loadAll();
    const index = songs.findIndex((s) => s.id === song.id);
    if (index !== -1) {
      songs[index] = song;
    } else {
      songs.push(song);
    }
    await this.saveAll(songs);
  }

  async remove(id: string): Promise<void> {
    const songs = await this.loadAll();
    const updated = this.removeById(id, songs);
    await this.saveAll(updated);
  }

  /**
   * Find a record by Spotify track ID.
   * @param spotifyId Spotify track ID.
   * @param songs Current list of songs.
   * @returns Matching record or undefined.
   */
  findBySpotifyId(spotifyId: string, songs: SongRecord[]): SongRecord | undefined {
    return songs.find((song) => song.spotifyId === spotifyId);
  }

  /**
   * Find a record by YouTube video ID.
   * @param youtubeId YouTube video ID.
   * @param songs Current list of songs.
   * @returns Matching record or undefined.
   */
  findByYoutubeId(youtubeId: string, songs: SongRecord[]): SongRecord | undefined {
    return songs.find((song) => song.youtubeId === youtubeId);
  }

  /**
   * Remove a record by internal ID.
   * @param id Stored record ID.
   * @param songs Current list of songs.
   * @returns Updated list.
   */
  removeById(id: string, songs: SongRecord[]): SongRecord[] {
    return songs.filter((song) => song.id !== id);
  }
}
