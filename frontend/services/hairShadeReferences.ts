// Base, shadow and highlight sampled from the strand areas of the Wella
// Koleston Perfect usage booklet (PDF pages 11, 14–16) and the supplied
// Majirel shade chart (*). Keys use the app's universal tones, not brand codes.
// These are digital chart samples for previews, not instrument readings.
export const HAIR_SHADE_REFERENCES: Readonly<Record<string, readonly [string, string, string]>> = {
  // Natural depths use the supplied ten-level chart as a visual anchor.
  // Smooth the black levels so differences in photo exposure do not reverse them.
  "1-NATURAL": ["#080708", "#020202", "#1d1c1e"],
  "2-NATURAL": ["#0e0a09", "#050403", "#251e1c"],
  "3-NATURAL": ["#140d0b", "#090504", "#302522"],
  "4-NATURAL": ["#1b100e", "#0f0604", "#3e302b"],
  "5-NATURAL": ["#20110e", "#0c0402", "#49372f"],
  "6-NATURAL": ["#3f231a", "#2a100a", "#65473c"],
  "7-NATURAL": ["#5e3b23", "#432210", "#8c6449"],
  "8-NATURAL": ["#a58058", "#724f2d", "#caa880"],
  "9-NATURAL": ["#bf9c75", "#926b43", "#dfc4a4"],
  "10-NATURAL": ["#d5ba9c", "#b49879", "#efd9bf"],
  "7-NATURAL-ASH": ["#806b55", "#58432b", "#a0876f"],
  "8-NATURAL-ASH": ["#a88a70", "#806347", "#cca98a"],
  "9-NATURAL-ASH": ["#c7ab88", "#b08f64", "#dcbf96"],
  "8-NATURAL-GOLD": ["#a57e59", "#8f683f", "#bf9862"],
  "9-NATURAL-GOLD": ["#b9906a", "#a07553", "#d5a978"],
  "10-NATURAL-GOLD": ["#cdb38c", "#b99c77", "#ddc5a3"],
  "5-ASH": ["#46382d", "#2a2311", "#5f5148"],
  "6-ASH": ["#716154", "#4c3c34", "#8e7c6d"],
  "7-ASH": ["#826d5c", "#574336", "#a5896e"],
  "8-ASH": ["#a88865", "#7a5e45", "#c7aa88"],
  "9-ASH": ["#bba28c", "#a08266", "#d0bbaa"],
  "10-ASH": ["#c7b698", "#ad987e", "#dac9af"],
  "8-GOLD": ["#997649", "#826037", "#af8962"],
  "9-GOLD": ["#c69b63", "#ab7d4c", "#cfbb9d"],
  "10-GOLD": ["#caa667", "#b99052", "#ddb57a"],
  "9-GOLD-ASH": ["#b08b5e", "#7d5b38", "#bd9e70"], // Majirel 9.31*
  "9-ASH-VIOLET": ["#b19688", "#897266", "#cfb0a1"],
  "10-ASH-VIOLET": ["#c7bbac", "#ada39d", "#d1c9be"],
  "9-PEARL": ["#baaaa0", "#a78f85", "#d2bbad"], // Koleston 9/8
  "10-PEARL": ["#b09e90", "#998888", "#c1b1a3"], // Koleston 10/8
  "5-COPPER": ["#4f2e27", "#331613", "#664840"],
  "6-COPPER": ["#99534b", "#80413e", "#bb6f5a"],
  "7-COPPER": ["#a55d45", "#964534", "#c0744d"],
  "8-COPPER": ["#b26b40", "#925140", "#d78d63"],
  "6-COPPER-GOLD": ["#813b28", "#623029", "#875447"],
  "7-COPPER-GOLD": ["#7b4733", "#6d3228", "#ac5e3d"],
  "8-COPPER-GOLD": ["#a96441", "#8b4c3b", "#ba8761"],
  "5-RED-VIOLET": ["#683843", "#442028", "#714f55"], // Koleston 5/46
  "8-RED-VIOLET": ["#9f303c", "#67272a", "#cb3c4b"], // Koleston 8/46
  "4-VIOLET": ["#401d2e", "#270c1e", "#58363f"],
  "5-VIOLET": ["#502e40", "#36172f", "#604352"],
  "5-MAHOGANY": ["#4a1819", "#340a09", "#5b302e"],
  "6-MAHOGANY": ["#562228", "#421417", "#6c3a3d"],
};
