export type TrackInfo = {
  name: string;
  artist: string;
};

export type SongRecord = {
  id: string;
  spotifyId?: string;
  youtubeId?: string;
  name: string;
  artist: string;
  createdAt: string;
  updatedAt: string;
};

export type SpotifyPlaylistTrack = {
  id: string;
  name: string;
  artist: string;
};

export type YoutubePlaylistItem = {
  videoId: string;
  playlistItemId: string;
  channelTitle: string;
  title: string;
};
