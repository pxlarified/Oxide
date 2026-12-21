// Phoenix Development x64. Reuse the retired Party Mode section
// (13) so Phoenix owns navigation, selection, scrolling and the page title.
// Only use the section if all original values match at these file offsets.
const legacy = {
  layout: '101686',
  name: 'Oxide settings',
  patches: [
    // Move General's byte slice to the padding after Other and append 13.
    // The existing pointer keeps its PE relocation. Remove 13 from Experience.
    { offset: 0x13d2a46a, before: '0000000000', after: '010203080d' },
    { offset: 0x13d2a4a0, before: '9cbbd2530100000004', after: '6abcd2530100000005' },
    { offset: 0x13d2a3dd, before: '0a0b0c0d0e0f10', after: '0a0b0c0e0f1010' },
    { offset: 0x13d2a528, before: '07', after: '06' },

    // Use the normal row style in both sidebar layouts, the Beaker glyph,
    // and the empty content renderer in place of Party Mode's controls.
    { offset: 0x16fc0e84, before: 'db134df2', after: '23144df2' },
    { offset: 0x16fc0ec8, before: '97134df2', after: 'df134df2' },
    { offset: 0x13d3aa92, before: '8a02', after: '2e00' },
    { offset: 0x94925a5, before: '0d', after: 'ff' }, // No seasonal artwork
    { offset: 0x13d3b23c, before: '87f85aec', after: '94f25aec' },

    // Keep both ten-byte slots, but display only the five-byte fallback.
    { offset: 0x16fa0cb1, before: Buffer.from('Party ModePOGGERMODE').toString('hex'),
      after: Buffer.from('Oxide'.padEnd(10) + 'OXIDE_MODS').toString('hex') },
    { offset: 0x9492ad1, before: '0a', after: '05' },
    { offset: 0x9492af3, before: '02d0ae9088cc5954', after: '0000000000000000' },
  ],
};

const current = {
  layout: '101991',
  name: 'Oxide settings',
  patches: [
    // The five spare bytes now follow family_center_panel. The pointer
    // includes the .rdata section's new 0xc00 file-to-RVA adjustment.
    { offset: 0x141b3c2b, before: '0000000000', after: '010203080d' },
    { offset: 0x141b3d80, before: '81481b540100000004', after: '2b481b540100000005' },
    { offset: 0x141b3cc2, before: '0a0b0c0d0e0f10', after: '0a0b0c0e0f1010' },
    { offset: 0x141b3e08, before: '07', after: '06' },

    // Normal rows, Beaker glyph, no artwork and the empty page renderer.
    { offset: 0x17bf8554, before: 'f958c0f2', after: '4159c0f2' },
    { offset: 0x17bf8598, before: 'b558c0f2', after: 'fd58c0f2' },
    { offset: 0x141baa4a, before: '8a02', after: '2e00' },
    { offset: 0xa7fd593, before: '0d', after: 'ff' },
    { offset: 0x141bb1f4, before: '689a07ec', after: 'e49307ec' },

    { offset: 0x17bd4a71, before: Buffer.from('Party ModePOGGERMODE').toString('hex'),
      after: Buffer.from('Oxide'.padEnd(10) + 'OXIDE_MODS').toString('hex') },
    { offset: 0xa7fdabf, before: '0a', after: '05' },
    { offset: 0xa7fdae1, before: '02d0ae9088cc5954', after: '0000000000000000' },
  ],
};

const latest = {
  layout: '102043',
  name: 'Oxide settings',
  patches: [
    // The five spare bytes now follow family_center_panel. The pointer
    // includes the .rdata section's new 0x1400 file-to-RVA adjustment.
    { offset: 0x14122213, before: '0000000000', after: '010203080d' },
    { offset: 0x14122368, before: '693612540100000004', after: '133612540100000005' },
    { offset: 0x141222aa, before: '0a0b0c0d0e0f10', after: '0a0b0c0e0f1010' },
    { offset: 0x141223f0, before: '07', after: '06' },

    // Normal rows, Beaker glyph, no artwork and the empty page renderer.
    { offset: 0x174dd438, before: 'b62dbcf2', after: 'fe2dbcf2' },
    { offset: 0x174dd47c, before: '722dbcf2', after: 'ba2dbcf2' },
    { offset: 0x1412a80a, before: '8a02', after: '2e00' },
    { offset: 0xa0a0134, before: '0d', after: 'ff' },
    { offset: 0x1412afe4, before: '555101ec', after: 'a94e01ec' },

    { offset: 0x174b55ce, before: Buffer.from('Party ModePOGGERMODE').toString('hex'),
      after: Buffer.from('Oxide'.padEnd(10) + 'OXIDE_MODS').toString('hex') },
    { offset: 0xa0a0660, before: '0a', after: '05' },
    { offset: 0xa0a0682, before: '02d0ae9088cc5954', after: '0000000000000000' },
  ],
};

export const windowsSidebars = [latest, current, legacy];

export function withSidebar(build, mods) {
  if (build.sidebar === false) return mods;
  // Builds before 0.1.5 used a boolean or omitted the field.
  const sidebar = build.sidebar == null || build.sidebar === true ? legacy :
    windowsSidebars.find(entry => entry.layout === build.sidebar);
  if (!sidebar) throw new Error('Unknown installed Oxide sidebar layout.');
  return [sidebar, ...mods];
}
