// Phoenix Development 2.0.101686 arm64, user/host/sidebar.rs.
// Rust builds a Vec of section headings, actions and dividers before handing
// ownership to the settings view. Use its string constructor and Vec grower.
typedef struct { uint64_t words[3]; } SidebarText;
typedef struct SidebarRow {
    uint64_t kind;
    SidebarText identifier, label, badge;
    uintptr_t context;
    const uintptr_t *callback;
    uint64_t reserved[8];
    uint16_t icon;
    uint8_t selected, destructive, accessory;
} SidebarRow;
_Static_assert(sizeof(SidebarRow) == 0xa8, "Unexpected sidebar row layout");
typedef struct { size_t capacity; SidebarRow *rows; size_t length; } SidebarList;

static OxideSettings *manager;
static uintptr_t resumeSidebar, resumeSelection;

static void openMods(void) {
    [manager open:nil];
}

__attribute__((used)) static void addOxideRows(SidebarList *list) {
    if (!list->length || list->length > list->capacity || (uint32_t)list->rows[0].kind != 3) return;
    sidebarPending = NO;
    uintptr_t base = (uintptr_t)_dyld_get_image_header(0);
    SidebarText (*text)(const char *, size_t) = (void *)(base + 0x7c15118);
    void (*grow)(SidebarList *) = (void *)(base + 0x2dcc00);

    // Rust Box<dyn Fn> with no captured state. Its zero-sized context needs
    // a non-null aligned address, but has no allocation or destructor.
    static const uintptr_t action[] = {
        0, 0, 1, (uintptr_t)openMods, (uintptr_t)openMods, (uintptr_t)openMods
    };
    SidebarRow extra[] = {
        { .kind = 2, .identifier = text("Oxide", sizeof("Oxide") - 1) },
        { .kind = 0, .identifier = text("us-oxide-mods", sizeof("us-oxide-mods") - 1), .label = text("Mods", 4),
          .badge = {{0xff}}, .context = 1, .callback = action, .icon = 46, // Beaker
          .selected = manager.page != nil, .accessory = 2 },
        { .kind = 7 }
    };
    size_t count = sizeof(extra) / sizeof(*extra);
    size_t original = list->length;
    for (size_t i = 0; i < count; i++) {
        if (list->length == list->capacity) grow(list);
        list->rows[list->length++] = extra[i];
    }
    memmove(list->rows + count, list->rows, original * sizeof(SidebarRow));
    memcpy(list->rows, extra, sizeof(extra));
}

// At this call site the list is at sp+0x1e0 and the previous call's return
// value is unused. Replay the four displaced instructions before continuing.
__attribute__((naked)) static void sidebar(void) {
    __asm__("add x0, sp, #0x1e0\n"
            "bl _addOxideRows\n"
            "add x8, sp, #0x1a8\n"
            "ldr q0, [x8, #0x20]\n"
            "str q0, [sp, #0x760]\n"
            "ldr x8, [sp, #0x1d8]\n"
            "adrp x16, _resumeSidebar@PAGE\n"
            "ldr x16, [x16, _resumeSidebar@PAGEOFF]\n"
            "br x16");
}

// Phoenix compares the selected section in w28 with each byte-sized section ID
// before building its children. 256 matches no section and never enters Rust state.
__attribute__((naked)) static void sidebarSelection(void) {
    __asm__("and w28, w0, #0xff\n"
            "adrp x16, _modsVisible@PAGE\n"
            "ldrb w16, [x16, _modsVisible@PAGEOFF]\n"
            "cbz w16, 1f\n"
            "mov w28, #256\n"
            "1: ldrb w19, [sp, #0x54f]\n"
            "cmp w28, w19\n"
            "cset w2, eq\n"
            "adrp x16, _resumeSelection@PAGE\n"
            "ldr x16, [x16, _resumeSelection@PAGEOFF]\n"
            "br x16");
}

static BOOL installJump(uintptr_t offset, NSString *expected, void (*target)(void)) {
    // ldr x16, #8 followed by br x16 and the absolute destination.
    struct { uint32_t load, branch; uintptr_t address; } jump = {0x58000050, 0xd61f0200, (uintptr_t)target};
    return replaceBytes(offset, decode(expected), [NSData dataWithBytes:&jump length:sizeof(jump)]);
}

static BOOL installSidebar(void) {
    uintptr_t base = (uintptr_t)_dyld_get_image_header(0);
    if (memcmp((void *)(base + 0x2dcc00), "\xfd\x7b\xbf\xa9\xfd\x03\x00\x91", 8) ||
        memcmp((void *)(base + 0x7c15118), "\x51\xa1\xb2\x14", 4)) return NO;
    resumeSidebar = base + 0x2e92cc;
    resumeSelection = base + 0x2e7584;
    return installJump(0x2e7574, @"1c1c0012f33f55399f03136be2179f1a", sidebarSelection) &&
           installJump(0x2e92bc, @"e8a306910009c03de0db813de8ef40f9", sidebar);
}
