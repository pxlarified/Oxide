// Phoenix Development 2.0.101686 x64. Reuse the retired Party Mode section
// (13) so Phoenix owns navigation, selection, scrolling and the page title.
// Only use the section if all original values match at these file offsets.
export const sidebar = {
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

// Older settings builds always installed the sidebar.
export function withSidebar(build, mods) {
  return build.sidebar === false ? mods : [sidebar, ...mods];
}
