#import <mach/mach_vm.h>
#import <AppKit/AppKit.h>
#import <mach-o/dyld.h>
#import <mach/mach.h>
#import <libkern/OSCacheControl.h>

static NSArray *mods;
static NSUserDefaults *preferences;

static id valueFor(NSDictionary *mod, NSString *key) {
    NSString *name = key ? [mod[@"id"] stringByAppendingFormat:@".%@", key] : mod[@"id"];
    NSDictionary *option = key ? mod[@"settings"][key] : nil;
    id saved = [preferences objectForKey:name];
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

@interface FirebirdSettings : NSObject
@property FirebirdPage *page;
@property NSString *failure;
@property id monitor;
@end

@implementation FirebirdSettings
- (void)close {
    if (!self.page) return;
    [NSEvent removeMonitor:self.monitor];
    self.monitor = nil;
    [self.page removeFromSuperview];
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
    if (self.page) return;
    NSWindow *window = NSApp.keyWindow ?: NSApp.mainWindow;
    if (!window || window.attachedSheet) return;
    self.page = [[FirebirdPage alloc] initWithFrame:window.contentView.bounds];
    self.page.failure = self.failure;
    [window.contentView addSubview:self.page];
    [self resize:[NSNotification notificationWithName:NSWindowDidResizeNotification object:window]];
    [window makeFirstResponder:self.page];
    self.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskKeyDown
        handler:^NSEvent *(NSEvent *event) {
            if (event.window != self.page.window) return event;
            if (event.type == NSEventTypeKeyDown) {
                if (event.keyCode == 53 || event.modifierFlags & NSEventModifierFlagCommand) [self close];
            } else {
                NSPoint point = [self.page.superview convertPoint:event.locationInWindow fromView:nil];
                if (![self.page hitTest:point]) [self close];
            }
            return event;
        }];
}
@end

#import "sidebar.h"

__attribute__((constructor)) static void startFirebird(void) {
    @autoreleasepool {
        preferences = [[NSUserDefaults alloc] initWithSuiteName:@"app.firebird.mods"];
        NSData *catalog = [[NSData alloc] initWithBase64EncodedString:@FIREBIRD_CATALOG options:0];
        mods = [NSJSONSerialization JSONObjectWithData:catalog options:0 error:NULL];
        manager = [FirebirdSettings new];
        if (!installSidebar()) NSLog(@"Firebird could not install the Phoenix settings sidebar.");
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
                NSURL *url = [NSBundle.mainBundle URLForResource:@"Discord" withExtension:@"icns"];
                NSImage *icon = [[NSImage alloc] initWithContentsOfURL:url];
                if (icon) NSApp.applicationIconImage = icon;
            }];
        [NSNotificationCenter.defaultCenter addObserver:manager selector:@selector(resize:)
            name:NSWindowDidResizeNotification object:nil];
    }
}
