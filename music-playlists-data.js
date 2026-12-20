// Shared by screens/index.html's Song List card (the quick-pick <select>,
// same pattern as beach-cams-data.js backs Live Video Feed's own picker)
// -- a plain-globals script, not a module, so the page just <script src>
// this and reads MUSIC_PLAYLISTS directly, no build step.

// Every id here is a YouTube playlist ID (the `list=` param), verified
// public when this list was put together. The RD-prefixed ones are
// YouTube's own official, auto-updating "radio" playlists (Hit List,
// Country Hotlist, Classic Rock's Greatest Hits, Songs of Summer,
// Christmas Hits) -- picking one of those means the keychain's Song
// List never goes stale as YouTube keeps it current, unlike a
// personal/channel playlist that could be edited or deleted later.
const MUSIC_PLAYLISTS = [
  { title: 'Golden Oldies Greatest Hits', genre: 'Oldies 50s/60s', id: 'PLpwHb97XjkRsFhZWADV34azMMRY4DZWmq' },
  { title: '70s Music Hits', genre: '70s', id: 'PLmXxqSJJq-yUF3jbzjF_pa--kuBuMlyQQ' },
  { title: '80s Music Hits', genre: '80s', id: 'PLmXxqSJJq-yXrCPGIT2gn8b34JjOrl4Xf' },
  { title: "90's Hits", genre: '90s', id: 'PL7DA3D097D6FDBC02' },
  { title: '00s Music Hits', genre: '2000s', id: 'PLDoNWpWHi2nLqrJyJTf19nueOiEleQqVL' },
  { title: 'The Hit List', genre: "Today's top hits", id: 'RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs' },
  { title: 'Country Hotlist', genre: 'Country', id: 'RDCLAK5uy_lJ8xZWiZj2GCw7MArjakb6b0zfvqwldps' },
  { title: "Classic Rock's Greatest Hits", genre: 'Classic rock', id: 'RDCLAK5uy_nZiG9ehz_MQoWQxY5yElsLHCcG0tv9PRg' },
  { title: 'Songs of Summer 2026', genre: 'Beach/summer', id: 'RDCLAK5uy_lGVd_xGC4tP_YwEfG0_oBU0HWdRPvctV8' },
  { title: 'Jet Star Reggae Hits', genre: 'Reggae', id: 'PL1RDc9-oOYe3Tu4kNsJYv9JbFp3L4DXQG' },
  { title: '100 Timeless Love Songs', genre: 'Love songs', id: 'PLk7fkqjP8_0kqcn1nirzkcSrBNkSTiQ9F' },
  { title: 'Best Workout Music', genre: 'Workout', id: 'PLTmkLbogp5MVPepNDfEJ9xAcI93pmuj1u' },
  { title: 'Lofi Girl Compilations', genre: 'Chill/lofi', id: 'PL6NdkXsPL07KN01gH2vucrHCEyyNmVEx4' },
  { title: 'Best Jazz Songs Of All Time', genre: 'Jazz', id: 'PLqWqQzIZU3eL3tvprEaKhw7Xi887g7fsi' },
  { title: 'Christmas Hits', genre: 'Christmas', id: 'RDCLAK5uy_kOeihDkxwRjMxrIyvzrY3K-iUiWeaxZhY' },
  { title: 'Dance Frequency', genre: 'Party/dance', id: 'PL9tY0BWXOZFvBK4oJZylITMXRxAPJvbr8' },
  { title: 'Acoustic Covers 2026', genre: 'Acoustic', id: 'PLzgNR90nQBQCmJdLinrmlo7_Ac8QLc6-i' },
  { title: "Today's R&B Hits", genre: 'R&B', id: 'PLkqz3S84Tw-R5RNP1mfhfMX4DqY_XWBWs' },
  { title: 'Old School Hip Hop', genre: 'Hip hop classics', id: 'PLKPMYbgiUf4V6Yx2VkBdfEiD8ItFEQvNA' },
  { title: 'Disney Songs', genre: 'Disney/family', id: 'PLTVRe9aECZ6eFMc7LUtXta79M-kq8hCM8' },
  { title: 'Jimmy Buffett - Songs You Know By Heart', genre: 'Beach / Margaritaville', id: 'PLSw9aIEGqfY_nnmv5OorXGr4UPfiHfJzR' },
  { title: 'Country Beach Songs', genre: 'Beach country', id: 'PL_sfAlbGA2SZLRFMZTBxkSg4gLSpOhICa' },
  { title: 'Best Summer Country Songs', genre: 'Summer country', id: 'PLLDVfSPfze0tExFaJFV09hr_EnRYgi_Fo' },
  { title: 'Yacht Rock + Smooth CCM', genre: 'Yacht rock', id: 'PL33E62911696AAF89' },
  { title: 'The Beach Boys - Made In USA', genre: 'Surf rock / Beach Boys', id: 'PLHYpStYnVRG6C9jMbqIc0s5I1ShRRuGzU' },
  { title: 'Surf Music - Surfer Songs', genre: 'Surf / chill beach', id: 'PL6w6y4GDwBpuKhGPOX-7blrxbyhajkG-z' },
  { title: 'Jack Johnson Music Videos', genre: 'Beach acoustic', id: 'PLpet_ybYm6y_G2Om0pJ0iK8F2s_vfDx6l' },
  { title: 'Bob Marley - Greatest Hits at Studio One', genre: 'Reggae / island', id: 'PLnvVNd96RFMSxb_fMSONneLUcTLVBc7Vh' },
  { title: 'Caribbean Steel Drums', genre: 'Steel drum / Caribbean', id: 'PLzGdgDVrjKkZug0d70PiYv0JHc7UG6ipF' },
  { title: 'Classic Carolina Beach Music', genre: 'Carolina beach / shag', id: 'PL_9c9OXdKi10U58QJ7L0Vgbxei6irs_IY' }
];
