// Phoenix Development arm64, user/host/sidebar.rs.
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
static SidebarText (*text)(const char *, size_t);
static void (*grow)(SidebarList *);

static void openMods(void) {
    [manager open:nil];
}

__attribute__((used)) static void addOxideRows(SidebarList *list) {
    if (!list->length || list->length > list->capacity || (uint32_t)list->rows[0].kind != 3) return;
    sidebarPending = NO;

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

// The previous call's return value is unused. Pass the list on the stack
// and replay the four displaced instructions for each Phoenix layout.
__attribute__((naked)) static void sidebar101686(void) {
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

__attribute__((naked)) static void sidebar102043(void) {
    __asm__("add x0, sp, #0x1b0\n"
            "bl _addOxideRows\n"
            "add x8, sp, #0x198\n"
            "ldr q0, [x8]\n"
            "str q0, [sp, #0x1210]\n"
            "ldr x8, [sp, #0x1a8]\n"
            "adrp x16, _resumeSidebar@PAGE\n"
            "ldr x16, [x16, _resumeSidebar@PAGEOFF]\n"
            "br x16");
}

__attribute__((naked)) static void sidebar101991(void) {
    __asm__("add x0, sp, #0x1f0\n"
            "bl _addOxideRows\n"
            "add x8, sp, #0x1b8\n"
            "ldr q0, [x8, #0x20]\n"
            "str q0, [sp, #0x1250]\n"
            "ldr x8, [sp, #0x1e8]\n"
            "adrp x16, _resumeSidebar@PAGE\n"
            "ldr x16, [x16, _resumeSidebar@PAGEOFF]\n"
            "br x16");
}

// Phoenix compares the selected section with each byte-sized section ID
// before building its children. 256 matches no section and never enters Rust state.
__attribute__((naked)) static void selection101686(void) {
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

__attribute__((naked)) static void selection102043(void) {
    __asm__("and w25, w0, #0xff\n"
            "adrp x16, _modsVisible@PAGE\n"
            "ldrb w16, [x16, _modsVisible@PAGEOFF]\n"
            "cbz w16, 1f\n"
            "mov w25, #256\n"
            "1: ldrb w28, [sp, #0x51f]\n"
            "cmp w25, w28\n"
            "cset w2, eq\n"
            "adrp x16, _resumeSelection@PAGE\n"
            "ldr x16, [x16, _resumeSelection@PAGEOFF]\n"
            "br x16");
}

__attribute__((naked)) static void selection101991(void) {
    __asm__("and w23, w0, #0xff\n"
            "adrp x16, _modsVisible@PAGE\n"
            "ldrb w16, [x16, _modsVisible@PAGEOFF]\n"
            "cbz w16, 1f\n"
            "mov w23, #256\n"
            "1: ldrb w19, [sp, #0x55f]\n"
            "cmp w23, w19\n"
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

static BOOL installSidebar(NSString *layout) {
    uintptr_t base = (uintptr_t)_dyld_get_image_header(0);
    if ([layout isEqual:@"102043"]) {
        if (memcmp((void *)(base + 0x265d7c), "\xfd\x7b\xbf\xa9\xfd\x03\x00\x91", 8) ||
            memcmp((void *)(base + 0x7c16254), "\x36\xc8\xbd\x14", 4)) return NO;
        text = (void *)(base + 0x7c16254);
        grow = (void *)(base + 0x265d7c);
        resumeSidebar = base + 0x1b4220;
        resumeSelection = base + 0x1b2b0c;
        return installJump(0x1b2afc, @"191c0012fc7f54393f031c6be2179f1a", selection102043) &&
               installJump(0x1b4210, @"e86306910001c03de087843de8d740f9", sidebar102043);
    }
    if ([layout isEqual:@"101991"]) {
        if (memcmp((void *)(base + 0x24d648), "\xfd\x7b\xbf\xa9\xfd\x03\x00\x91", 8) ||
            memcmp((void *)(base + 0x7c1669c), "\x74\x4e\xbf\x14", 4)) return NO;
        text = (void *)(base + 0x7c1669c);
        grow = (void *)(base + 0x24d648);
        resumeSidebar = base + 0x258400;
        resumeSelection = base + 0x2567d8;
        return installJump(0x2567c8, @"171c0012f37f5539ff02136be2179f1a", selection101991) &&
               installJump(0x2583f0, @"e8e306910009c03de097843de8f740f9", sidebar101991);
    }
    if (![layout isEqual:@"101686"]) return NO;
    if (memcmp((void *)(base + 0x2dcc00), "\xfd\x7b\xbf\xa9\xfd\x03\x00\x91", 8) ||
        memcmp((void *)(base + 0x7c15118), "\x51\xa1\xb2\x14", 4)) return NO;
    text = (void *)(base + 0x7c15118);
    grow = (void *)(base + 0x2dcc00);
    resumeSidebar = base + 0x2e92cc;
    resumeSelection = base + 0x2e7584;
    return installJump(0x2e7574, @"1c1c0012f33f55399f03136be2179f1a", selection101686) &&
           installJump(0x2e92bc, @"e8a306910009c03de0db813de8ef40f9", sidebar101686);
}
