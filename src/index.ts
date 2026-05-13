import { createServer } from "node:http";
import { loadConfig, saveConfig } from "./config";
import { SpotifyApi } from "./clients/spotifyApi";
import { YoutubeApi } from "./clients/youtubeApi";
import { SongStore } from "./storage/songStore";
import { SyncAgent } from "./services/syncAgents";
import { SyncEngine } from "./services/syncEngine";
import { WebhookNotifier } from "./services/webhookNotifier";
import { fetchSpotifyRefreshToken, fetchYoutubeRefreshToken } from "./services/oauthFlow";
import { blank, error, info, success, system, warn } from "./utils/logger";

async function main(): Promise<void> {
  const config = await loadConfig();
  let updated = false;

  if (!config.spotify.refreshToken) {
    try {
      config.spotify.refreshToken = await fetchSpotifyRefreshToken(config.spotify);
      updated = true;
    } catch (err) {
      error("Failed to fetch Spotify refresh token:", err);
      return;
    }
  }

  if (!config.youtube.refreshToken) {
    try {
      config.youtube.refreshToken = await fetchYoutubeRefreshToken(config.youtube);
      updated = true;
    } catch (err) {
      error("Failed to fetch YouTube refresh token:", err);
      return;
    }
  }

  if (updated) {
    await saveConfig(config);
    success("Auth token saved!");
  }

  const spotify = new SpotifyApi({
    clientId: config.spotify.clientId,
    clientSecret: config.spotify.clientSecret,
    refreshToken: config.spotify.refreshToken
  });
  const youtube = new YoutubeApi({
    clientId: config.youtube.clientId,
    clientSecret: config.youtube.clientSecret,
    refreshToken: config.youtube.refreshToken
  });

  const store = new SongStore();
  const notifier = new WebhookNotifier(config.webhook);
  const agent = new SyncAgent(spotify, youtube, store, {
    spotifyPlaylistId: config.spotify.playlistId,
    youtubePlaylistId: config.youtube.playlistId
  });
  const engine = new SyncEngine(agent, notifier, config.sync.intervalMs);

  if (config.server.enabled) {
    startServer(config.server.port);
  }

  blank();
  await spotify.displayUserInfo();
  await youtube.displayUserInfo();
  await engine.runInitial();
  engine.start();
}

/**
 * Start a small health server.
 * @param port Server port.
 */
function startServer(port: number): void {
  const server = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not Found" }));
  });

  server.listen(port, () => {
  });
}

main().catch((err) => {
  error("Fatal error:", err);
});
