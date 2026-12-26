#import <mach/mach_vm.h>
#import <AppKit/AppKit.h>
#import <mach-o/dyld.h>
#import <mach/mach.h>
#import <libkern/OSCacheControl.h>

static NSArray *mods;
__attribute__((used)) static uint8_t modsVisible;
static NSUserDefaults *preferences;

static id valueFor(NSDictionary *mod, NSString *key) {
    NSString *name = key ? [mod[@"id"] stringByAppendingFormat:@".%@", key] : mod[@"id"];
    NSDictionary *option = key ? mod[@"settings"][key] : nil;
    id saved = [preferences objectForKey:name];
    if (!saved && mod[@"file"]) {
        NSString *legacy = key ? [mod[@"file"] stringByAppendingFormat:@".%@", key] : mod[@"file"];
        saved = [preferences objectForKey:legacy];
    }
    if (option[@"choices"] ? [option[@"choices"] containsObject:saved] : [saved isKindOfClass:NSNumber.class])
        return saved;
    return key ? option[@"default"] : mod[@"enabled"];
}

static NSData *decode(NSString *hex) {
    NSMutableData *data = [NSMutableData dataWithLength:hex.length / 2];
    for (NSUInteger i = 0; i < data.length; i++) {
        unsigned value;
        sscanf(hex.UTF8String + 2 * i, "%2x", &value);
        ((uint8_t *)data.mutableBytes)[i] = value;
    }
    return data;
}

// Run before Phoenix starts any of its threads. Only the private copy changes.
static BOOL replaceBytes(uintptr_t offset, NSData *before, NSData *after) {
    uintptr_t address = (uintptr_t)_dyld_get_image_header(0) + offset;
    if (before.length != after.length) return NO;
    if (memcmp((void *)address, before.bytes, before.length)) return NO;
    mach_port_t task = mach_task_self();
    if (mach_vm_protect(task, address, after.length, FALSE,
                        VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY) != KERN_SUCCESS) return NO;
    memcpy((void *)address, after.bytes, after.length);
    sys_icache_invalidate((void *)address, after.length);
    if (mach_vm_protect(task, address, after.length, FALSE,
                        VM_PROT_READ | VM_PROT_EXECUTE) != KERN_SUCCESS) abort();
    return YES;
}

#import "page.h"

@interface OxideSettings : NSObject
@property OxidePage *page;
@property NSString *failure;
@property id monitor;
@property BOOL leaving;
@end

static BOOL sidebarPending;

// GPUI caches the sidebar until its hover state changes. Send movement only
// to the clicked view, after Rust has finished dispatching the Mods action.
static void updateHover(NSView *view, NSPoint point) {
    NSEvent *event = [NSEvent mouseEventWithType:NSEventTypeMouseMoved location:point
        modifierFlags:NSEvent.modifierFlags timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:view.window.windowNumber context:nil eventNumber:0 clickCount:0 pressure:0];
    [view mouseMoved:event];
}

static void refreshSidebar(NSWindow *window) {
    sidebarPending = YES;
    NSView *root = window.contentView;
    NSPoint point = window.mouseLocationOutsideOfEventStream;
    NSView *target = [root hitTest:[root.superview convertPoint:point fromView:nil]];
    while (target && ![target isKindOfClass:NSClassFromString(@"GPUIView")]) target = target.superview;
    target = target ?: root;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!sidebarPending || target.window != window || !window.isVisible) return;
        updateHover(target, NSMakePoint(-1, -1));
        updateHover(target, window.mouseLocationOutsideOfEventStream);
        [target.layer setNeedsDisplay];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 250 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
            if (sidebarPending) NSLog(@"Oxide sidebar did not rebuild after changing settings.");
        });
    });
}

@implementation OxideSettings
- (void)close {
    if (!self.page) return;
    [NSEvent removeMonitor:self.monitor];
    self.monitor = nil;
    modsVisible = 0;
    sidebarPending = NO;
    if (self.leaving) refreshSidebar(self.page.window);
    self.leaving = NO;
    [self.page transitionVisible:NO];
    self.page = nil;
}

- (void)resize:(NSNotification *)note {
    NSView *root = self.page.superview;
    if (!root || note.object != root.window) return;
    // Phoenix centers a 1200 pt settings dialog with 40 pt margins and a 252 pt sidebar.
    NSRect frame = NSInsetRect(root.bounds, 40, 40);
    if (frame.size.width > 1200) {
        frame.origin.x = floor(NSMidX(frame) - 600);
        frame.size.width = 1200;
    }
    frame.origin.x += 253;
    frame.size.width -= 254;
    frame = NSInsetRect(frame, 0, 1);
    self.page.frame = frame;
    self.page.needsDisplay = YES;
}

- (void)open:(id)sender {
    self.leaving = NO;
    if (self.page) return;
    NSWindow *window = NSApp.keyWindow ?: NSApp.mainWindow;
    if (!window || window.attachedSheet) return;
    self.page = [[OxidePage alloc] initWithFrame:window.contentView.bounds];
    modsVisible = 1;
    refreshSidebar(window);
    self.page.failure = self.failure;
    [window.contentView addSubview:self.page];
    [self resize:[NSNotification notificationWithName:NSWindowDidResizeNotification object:window]];
    [self.page transitionVisible:YES];
    [window makeFirstResponder:self.page];
    __block BOOL pressedOutside = NO;
    NSEventMask events = NSEventMaskLeftMouseDown | NSEventMaskLeftMouseUp | NSEventMaskKeyDown;
    self.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:events
        handler:^NSEvent *(NSEvent *event) {
            if (event.window != self.page.window) return event;
            if (event.type == NSEventTypeKeyDown) {
                if (event.keyCode == 53 || event.modifierFlags & NSEventModifierFlagCommand) [self close];
            } else {
                NSPoint point = [self.page.superview convertPoint:event.locationInWindow fromView:nil];
                BOOL outside = ![self.page hitTest:point];
                if (event.type == NSEventTypeLeftMouseDown) {
                    pressedOutside = outside;
                } else {
                    // Hold the sidebar layout until Phoenix dispatches the click.
                    // Expanding the old section on mouse-down moves the target row.
                    self.leaving = pressedOutside && outside;
                    pressedOutside = NO;
                    if (self.leaving) {
                        OxidePage *page = self.page;
                        dispatch_async(dispatch_get_main_queue(), ^{
                            if (self.page == page && self.leaving) [self close];
                        });
                    }
                }
            }
            return event;
        }];
}
@end

#import "../macos/Update.h"
#import "sidebar.h"
#import "vc-double-click.h"

__attribute__((constructor)) static void startOxide(void) {
    @autoreleasepool {
        NSString *domain = @"app.oxide.mods";
        preferences = [[NSUserDefaults alloc] initWithSuiteName:domain];
        if (![preferences persistentDomainForName:domain]) {
            NSDictionary *previous = [preferences persistentDomainForName:@"app.firebird.mods"];
            if (previous.count) [preferences setPersistentDomain:previous forName:domain];
        }
        mods = [NSBundle.mainBundle objectForInfoDictionaryKey:@"OxideMods"];
        manager = [OxideSettings new];
        NSString *layout = [NSBundle.mainBundle objectForInfoDictionaryKey:@"OxideSidebar"];
        if (layout.length && !installSidebar(layout))
            NSLog(@"Oxide could not install the Phoenix settings sidebar.");
        for (NSDictionary *mod in mods) {
            if (![valueFor(mod, nil) boolValue]) continue;
            for (NSDictionary *patch in mod[@"patches"]) {
                if (patch[@"setting"] && ![valueFor(mod, patch[@"setting"]) isEqual:patch[@"when"] ?: @YES])
                    continue;
                if (!replaceBytes([patch[@"offset"] unsignedLongLongValue], decode(patch[@"before"]), decode(patch[@"after"])))
                    manager.failure = [NSString stringWithFormat:@"Could not apply all patches for %@.", mod[@"name"]];
            }
        }
        // The Dock can reuse Discord Development's icon because the apps share a bundle ID.
        [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidFinishLaunchingNotification
            object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
                for (NSDictionary *mod in mods)
                    if ([mod[@"id"] isEqual:@"vcDoubleClick"] && [valueFor(mod, nil) boolValue])
                        installVoiceDoubleClick(mod[@"voiceLabelPattern"]);
                NSURL *url = [NSBundle.mainBundle URLForResource:@"Discord" withExtension:@"icns"];
                NSImage *icon = [[NSImage alloc] initWithContentsOfURL:url];
                checkOxideUpdate();
                if (icon) NSApp.applicationIconImage = icon;
            }];
        [NSNotificationCenter.defaultCenter addObserver:manager selector:@selector(resize:)
            name:NSWindowDidResizeNotification object:nil];
    }
}
