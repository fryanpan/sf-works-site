// The streets a comfort story's step may point out by name (its state's "callouts": ["JFK Promenade", ...]). Each is
// drawn on the map (src/pages/transportation-comfort-map.mjs): its blocks outlined, and a card with its name, its
// average % comfortable from the map's data, and a photo taken on it.
//
//   street, lane   its blocks: the street's name and lane type in data/comfort-map/blocks.json
//   west           only the blocks east of this longitude
//   north          only the blocks that start south of this latitude
//   to, phone      where its card's middle goes, in pixels from its blocks' middle, on a wide screen and on a phone
//   photo          a Creative Commons photo: a Mapillary image's id or an image's address, its author, licence and page
//
//   corner         instead of a street: a walking corner, [longitude, latitude], ringed with the card's words as its label
//
// Photos were looked at on 2026-12-11. 17th Street has none: Mapillary's on the quick build's blocks are from before it
// was built in 2025, and Wikimedia Commons has none.

const mapillary = (id, by) => ({ mapillary: id, by, license: "CC BY-SA 4.0", href: `https://www.mapillary.com/app/?pKey=${id}&focus=photo` });

export const CALLOUTS = {
  "JFK Promenade": { street: "JOHN F KENNEDY DR", lane: "Path or hard barrier", to: [-150, -200], phone: [-10, -165], photo: mapillary("789387770546237", "pixelpete") },
  "Slow Sanchez": { street: "SANCHEZ ST", lane: "Slow Street, no lane", to: [330, 95], phone: [80, 190], photo: mapillary("471836435845460", "marker_geo1") },
  "Portola painted lane": { street: "PORTOLA DR", lane: "Painted lane on an arterial", to: [-254, 110], phone: [-49, 178], photo: mapillary("1663817332022830", "marker_geo1") },
  "Valencia": { street: "VALENCIA ST", lane: "Separated lane (flex posts)", to: [-220, 190], phone: [10, 185],
    photo: { img: "https://commons.wikimedia.org/wiki/Special:FilePath/Side-running%20bike%20lane%20on%20Valencia%20Street,%20June%202025.jpg?width=400", by: "Pi.1415926535", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Side-running_bike_lane_on_Valencia_Street,_June_2025.jpg" } },
  // the walking story's first step (Bryan, 2026-12-11): "Highlight one intersection that's an A with label "Grade A
  // (calmest)"", then "a different intersection that's an F with label "Grade F (highest stress)"". Diamond and
  // Elizabeth in Noe Valley, an all-way stop; and crossing 19th Avenue at Denslowe Drive, with no signal.
  "Grade A (calmest)": { corner: [-122.43638, 37.75196], to: [170, -120], phone: [60, -150] },
  "Grade F (highest stress)": { corner: [-122.47485, 37.72491], to: [-60, -150], phone: [-40, -150] },
  // the Upper Great Highway between Lincoln Way and Sloat Boulevard, car-free since April 2025
  "Sunset Dunes": { street: "GREAT HWY", lane: "Path or hard barrier", north: 37.7641, to: [90, 140], phone: [70, 120],
    photo: { img: "https://commons.wikimedia.org/wiki/Special:FilePath/Sunset%20Dunes%20park,%20San%20Francisco%20(May%202025)%2001.jpg?width=400", by: "BriefEdits", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Sunset_Dunes_park,_San_Francisco_(May_2025)_01.jpg" } },
  "17th Street Quick Build": { street: "17TH ST", lane: "Separated lane (flex posts)", west: -122.4135, to: [220, 60], phone: [20, -190] },
};
