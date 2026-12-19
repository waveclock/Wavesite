// Shared by 404.html (the live per-town tide/tag page, which actually
// renders these) and admin/beach-cams/ (the map + link-checker tool) --
// a single plain-globals script, not a module, so both pages can just
// <script src> it and read BEACH_CAM_RADIUS_MI/BEACH_CAMS directly, no
// build step or duplication between the two.

// Used by 404.html's findBeachCam (see its own comment there) to pick
// the nearest BEACH_CAMS entry to a station's lat/lon, nearest-match
// wins when a device's coordinate falls within more than one town's
// radius (towns this close together do overlap, e.g. Margate/Ventnor).
// 5 miles comfortably covers in-town geocoding/station variance while
// staying far short of Ocean City, MD (roughly 65 miles from Ocean
// City, NJ) -- the same false-positive a plain town-name match was
// built to avoid in the first place.
const BEACH_CAM_RADIUS_MI = 5;

// One entry per shore town with a live cam. Ocean City's own
// coordinate, title, caption, and both video IDs are UNCHANGED from
// before this was a list -- kept first, exactly as they were. Every
// other entry came from a links-and-captions list sent directly for
// this feature, added in batches over time; coordinates for towns this
// app already tracks elsewhere (see functions/lib/streetWater.js's
// STREET_WATER_TOWNS) reuse that same point rather than re-geocoding;
// every other coordinate was looked up fresh (town/harbor center, not
// a specific camera's own position -- there usually isn't one). Wildwood
// and North Wildwood used to share one combined "The Wildwoods" entry
// anchored at North Wildwood's own coordinate, on the assumption that
// the boroughs are close enough it wouldn't matter -- but once West
// Wildwood (a real, separately-geocoded borough that happens to sit
// almost exactly between the two, slightly bayward) got its own entry,
// it out-competed that combined entry for anyone actually standing in
// Wildwood proper, matching West Wildwood instead. Now split into two
// entries, each at its own real town center, so nearest-match resolves
// correctly for both. A few towns genuinely do cluster close enough
// that two circles overlap regardless (e.g. Margate/Ventnor/Longport,
  // or the Wildwoods/Stone Harbor/Avalon group) -- that's expected, not
  // a bug: nearest-match still resolves each town's own point to itself
  // (see admin/beach-cams/'s own link/coord checks), it just means a
  // point genuinely between two towns can go to whichever is actually
  // closer, including a third town neither request was about. A cam's
  // own `caption` is optional -- only the second cam ever needs one
  // (second-cam captions render under the top one); Ocean City's
  // second cam has none, same as always. Many towns have no live cam
  // of their own and reuse a nearby one instead, per each batch's own
  // source list.
const BEACH_CAMS = [
  {
    lat: 39.2776, lon: -74.5746,
    title: 'OCNJ Fishing Pier', caption: 'Live from 14th Street Fishing Pier',
    cams: [{ ytId: 'EZkrTj5WfSE' }, { ytId: '9S4VUEFfo_g' }]
  },
  {
    lat: 38.9889, lon: -74.8198,
    title: 'Wildwood', caption: 'North Wildwood Beach',
    cams: [{ ytId: 'Ntxh0ODhdXw' }, { ytId: '-Y7U1t8iTgk', caption: 'Wildwoods Sign, Boardwalk' }]
  },
  {
    lat: 39.0001, lon: -74.7993,
    title: 'North Wildwood', caption: 'North Wildwood Beach',
    cams: [{ ytId: 'Ntxh0ODhdXw' }, { ytId: '-Y7U1t8iTgk', caption: 'Wildwoods Sign, Boardwalk' }]
  },
  {
    lat: 39.1534, lon: -74.6929,
    title: 'Sea Isle City', caption: 'Sea Isle City Beach Patrol',
    cams: [{ ytId: 'FYOGiFH60uM' }, { ytId: 'BY_Lar5zLr8', caption: 'Spinnaker Condos, Promenade' }]
  },
  {
    lat: 39.3279, lon: -74.5035,
    title: 'Margate', caption: 'Exeter Avenue Beach',
    cams: [{ ytId: 'nXGXEhR32Is' }, { ytId: 'VuM5l3WV7rw', caption: 'Margate Ocean View' }]
  },
  {
    lat: 39.3401, lon: -74.4774,
    title: 'Ventnor', caption: 'Looking North to Ventnor & Atlantic City',
    cams: [{ ytId: 'rA2dkqcDGM4' }, { ytId: 'xtd0FFERLUo', caption: 'Atlantic City Boardwalk' }]
  },
  {
    lat: 38.5390, lon: -75.0552,
    title: 'Bethany Beach', caption: 'Rehoboth Boardwalk',
    cams: [{ ytId: 'lq15dNFXISw' }, { ytId: 'gV2Lj_a-IoQ', caption: 'Cape May Cove & Lighthouse' }]
  },
  {
    lat: 38.5196, lon: -75.0574,
    title: 'South Bethany', caption: 'Rehoboth Boardwalk',
    cams: [{ ytId: 'lq15dNFXISw' }, { ytId: 'gV2Lj_a-IoQ', caption: 'Cape May Cove & Lighthouse' }]
  },
  {
    lat: 39.1012, lon: -74.7177,
    title: 'Avalon', caption: 'Sea Isle City Beach Patrol',
    cams: [{ ytId: 'FYOGiFH60uM' }, { ytId: '9S4VUEFfo_g', caption: '14th Street Fishing Pier, Ocean City' }]
  },
  {
    lat: 28.9639, lon: -80.9047,
    title: 'Edgewater', caption: 'New Smyrna Beach',
    cams: [{ ytId: '550p9smwjPM' }, { ytId: 'ZCozdEGwkDI', caption: 'Ponce Inlet Beach' }]
  },
  {
    lat: 42.5404, lon: -70.8870,
    title: 'Beverly', caption: 'Jubilee Yacht Club, Beverly Harbor SE',
    cams: [{ ytId: 'DI9laE9ufAM' }, { ytId: 'ZlmEdBfHqsM', caption: 'Jubilee Yacht Club, Beverly Harbor SW' }]
  },
  {
    lat: 39.4101, lon: -74.3646,
    title: 'Brigantine', caption: 'Atlantic City Live Cams',
    cams: [{ ytId: '2WmTS_bBwyM' }, { ytId: 'rA2dkqcDGM4', caption: 'Margate Fishing Pier looking north' }]
  },
  {
    lat: 38.9333, lon: -74.9214,
    title: 'Cape May', caption: 'Cape May Cove & Lighthouse',
    cams: [{ ytId: 'gV2Lj_a-IoQ' }, { ytId: 'BY_Lar5zLr8', caption: 'Spinnaker Condos, Sea Isle City' }]
  },
  {
    lat: 26.5181, lon: -82.1911,
    title: 'Captiva', caption: 'EarthCam Sanibel Island',
    cams: [{ ytId: '4LTSTw4jnZc' }, { ytId: 'ZtrNffrXPdw', caption: 'Sanibel Lighthouse Beach' }]
  },
  {
    lat: 41.3832, lon: -71.6419,
    title: 'Charlestown', caption: 'Narragansett Town Beach',
    cams: [{ ytId: 'Q6eZVkUKFxo' }, { ytId: 'ejDld-hWwiU', caption: 'North Lighthouse, Block Island' }]
  },
  {
    lat: 38.6928, lon: -75.0747,
    title: 'Dewey Beach', caption: 'Rehoboth Boardwalk',
    cams: [{ ytId: 'lq15dNFXISw' }, { ytId: 'TZV_F8a25bQ', caption: 'Dewey Beach Osprey Nest, Rehoboth Bay' }]
  },
  {
    lat: 36.9300, lon: -76.1838,
    title: 'East Beach', caption: 'Ocean View, Norfolk',
    cams: [{ ytId: 'nfRxBC7nPbE' }, { ytId: 'ifQDjgVC2jI', caption: 'Buckroe Beach, Hampton' }]
  },
  {
    lat: 32.6552, lon: -79.9404,
    title: 'Folly Beach', caption: 'Wild Dunes, Isle of Palms',
    cams: [{ ytId: 'BOuaS5H-R_0' }, { ytId: 'QIJku1LZGRE', caption: 'Sea Pines Beach Club, Hilton Head' }]
  },
  {
    lat: 29.3025, lon: -94.7742,
    title: 'Galveston', caption: "Murdoch's, Galveston Seawall",
    cams: [{ ytId: 'aZ0tx7eeLYU' }, { ytId: 'HkHhXsWci7Q', caption: 'Seawall & Pleasure Pier' }]
  },
  {
    lat: 38.0115, lon: -75.3902,
    title: 'Greenbackville', caption: 'Oceanfront, Ocean City MD',
    cams: [{ ytId: 'zGima24vRHM' }, { ytId: 'ainpFGj86q4', caption: '45th Street Bay Cam, Ocean City MD' }]
  },
  {
    lat: 39.3113, lon: -74.5270,
    title: 'Longport', caption: 'Margate panoramic toward Longport',
    cams: [{ ytId: '8be_ykDhH3Q' }, { ytId: 'IzB63bzWPFg', caption: 'Ocean City Fishing Pier looking south' }]
  },
  {
    lat: 34.0350, lon: -118.6950,
    title: 'Malibu', caption: 'Malibu Beach 24/7',
    cams: [{ ytId: 'E0TZTmTK-Ws' }, { ytId: 'v97JpT3ZA0w', caption: 'Santa Monica Beach & Pier' }]
  },
  {
    lat: 38.9764, lon: -74.9515,
    title: 'North Cape May', caption: 'Cape May Cove & Lighthouse',
    cams: [{ ytId: 'gV2Lj_a-IoQ' }, { ytId: '-Y7U1t8iTgk', caption: 'Wildwoods Sign, Wildwood' }]
  },
  {
    lat: 29.0947, lon: -80.9425,
    title: 'Ponce Inlet', caption: 'Ponce Inlet Beach',
    cams: [{ ytId: 'ZCozdEGwkDI' }, { ytId: '550p9smwjPM', caption: 'New Smyrna Beach' }]
  },
  {
    lat: 29.1190, lon: -81.0029,
    title: 'Port Orange', caption: 'Dunlawton Beach, Daytona Beach Shores',
    cams: [{ ytId: '3hwTkO_5KXo' }, { ytId: 'p1s7EdZgGvU', caption: 'Ormond Beach' }]
  },
  {
    lat: 38.7210, lon: -75.0760,
    title: 'Rehoboth Beach', caption: 'Rehoboth Boardwalk',
    cams: [{ ytId: 'lq15dNFXISw' }, { ytId: 'tXVF9ssb55w', caption: 'Lewes Yacht Club, Lewes' }]
  },
  {
    lat: 42.5195, lon: -70.8967,
    title: 'Salem', caption: 'Beverly Harbor SE',
    cams: [{ ytId: 'DI9laE9ufAM' }, { ytId: 'ZlmEdBfHqsM', caption: 'Beverly Harbor SW' }]
  },
  {
    lat: 27.9586, lon: -82.8267,
    title: 'Sand Key', caption: 'The Edge Hotel, Clearwater Beach',
    cams: [{ ytId: 'V7sUbjD_e3I' }, { ytId: 'ICY7eH5rONo', caption: "Shephard's Beach Resort, Clearwater Beach" }]
  },
  {
    lat: 36.7461, lon: -75.9442,
    title: 'Sandbridge Beach', caption: 'Ocean View, Norfolk',
    cams: [{ ytId: 'nfRxBC7nPbE' }, { ytId: 'ifQDjgVC2jI', caption: 'Buckroe Beach, Hampton' }]
  },
  {
    lat: 30.3615, lon: -86.1591,
    title: 'Santa Rosa Beach', caption: '31 on 30A Beach Cam',
    cams: [{ ytId: 'hlmg11f-bNY' }, { ytId: 'czO14w_W96M', caption: '30A Beaches Live Webcams' }]
  },
  {
    lat: 39.0460, lon: -74.7640,
    title: 'Stone Harbor', caption: 'Sea Isle City Beach Patrol',
    cams: [{ ytId: 'FYOGiFH60uM' }, { ytId: 'Ntxh0ODhdXw', caption: 'North Wildwood Beach' }]
  },
  {
    lat: 36.8484, lon: -75.9742,
    title: 'Virginia Beach', caption: 'Ocean View, Norfolk',
    cams: [{ ytId: 'nfRxBC7nPbE' }, { ytId: 'ifQDjgVC2jI', caption: 'Buckroe Beach, Hampton' }]
  },
  {
    lat: 39.0006, lon: -74.8236,
    title: 'West Wildwood', caption: 'Wildwoods Sign, Boardwalk',
    cams: [{ ytId: '-Y7U1t8iTgk' }, { ytId: 'Ntxh0ODhdXw', caption: 'North Wildwood Beach' }]
  }
];
