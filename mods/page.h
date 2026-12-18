static NSColor *rgb(unsigned color) {
    return [NSColor colorWithSRGBRed:((color >> 16) & 255) / 255.0
                              green:((color >> 8) & 255) / 255.0 blue:(color & 255) / 255.0 alpha:1];
}

@interface FirebirdSwitch : NSButton
@end
@implementation FirebirdSwitch
- (void)drawRect:(NSRect)dirty {
    BOOL on = self.state == NSControlStateValueOn;
    NSColor *color = rgb(on ? 0x5865f2 : 0x2d2e33);
    [[color colorWithAlphaComponent:self.enabled ? 1 : .45] setFill];
    NSBezierPath *track = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.bounds, .5, .5)
                                                       xRadius:12 yRadius:12];
    [track fill];
    [rgb(on ? 0x6370fa : 0x45464c) setStroke];
    [track stroke];
    [[NSColor.whiteColor colorWithAlphaComponent:self.enabled ? 1 : .5] setFill];
    [[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(on ? 28 : 4, 4, 16, 16)] fill];
}
@end

@interface FirebirdCanvas : NSView
@end
@implementation FirebirdCanvas
- (BOOL)isFlipped { return YES; }
@end

@interface FirebirdPage : FirebirdCanvas
@property NSScrollView *scroll;
@property FirebirdCanvas *body;
@property NSMutableArray<NSControl *> *controls;
@property NSString *failure;
@end

@implementation FirebirdPage
- (BOOL)acceptsFirstResponder { return YES; }

- (void)change:(NSControl *)control {
    if ([control isKindOfClass:NSPopUpButton.class]) {
        [preferences setObject:((NSPopUpButton *)control).titleOfSelectedItem forKey:control.identifier];
        return;
    }
    BOOL on = ((NSButton *)control).state == NSControlStateValueOn;
    [preferences setBool:on forKey:control.identifier];
    NSString *prefix = [control.identifier stringByAppendingString:@"."];
    for (NSControl *child in self.controls)
        if ([child.identifier hasPrefix:prefix]) child.enabled = on;
}

- (void)addControl:(NSDictionary *)mod key:(NSString *)key {
    NSDictionary *option = key ? mod[@"settings"][key] : nil;
    NSControl *control;
    if (option[@"choices"]) {
        NSPopUpButton *popup = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];
        [popup addItemsWithTitles:option[@"choices"]];
        [popup selectItemWithTitle:valueFor(mod, key)];
        [popup sizeToFit];
        control = popup;
    } else {
        FirebirdSwitch *button = [[FirebirdSwitch alloc] initWithFrame:NSMakeRect(0, 0, 48, 24)];
        [button setButtonType:NSButtonTypeSwitch];
        button.title = @"";
        button.bordered = NO;
        button.state = [valueFor(mod, key) boolValue];
        control = button;
    }
    control.accessibilityLabel = option ? option[@"label"] : mod[@"name"];
    control.identifier = key ? [mod[@"id"] stringByAppendingFormat:@".%@", key] : mod[@"id"];
    control.target = self;
    control.action = @selector(change:);
    control.enabled = !key || [valueFor(mod, nil) boolValue];
    [self.controls addObject:control];
    [self.body addSubview:control];
}

- (instancetype)initWithFrame:(NSRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    self.wantsLayer = YES;
    self.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    self.scroll = [[NSScrollView alloc] initWithFrame:NSZeroRect];
    self.scroll.hasVerticalScroller = YES;
    self.scroll.autohidesScrollers = YES;
    self.scroll.drawsBackground = NO;
    self.body = [FirebirdCanvas new];
    self.scroll.documentView = self.body;
    [self addSubview:self.scroll];
    self.controls = [NSMutableArray array];
    for (NSDictionary *mod in mods) {
        [self addControl:mod key:nil];
        for (NSString *key in [[mod[@"settings"] allKeys] sortedArrayUsingSelector:@selector(compare:)])
            [self addControl:mod key:key];
    }
    return self;
}

// Leave Phoenix's own close button visible and clickable.
- (NSView *)hitTest:(NSPoint)point {
    NSPoint local = [self convertPoint:point fromView:self.superview];
    if (local.y < 48 && local.x > NSWidth(self.bounds) - 48) return nil;
    return [super hitTest:point];
}

- (void)drawRect:(NSRect)dirty {
    NSRect bounds = self.bounds;
    [rgb(0x35363c) setFill];
    NSRectFill(NSMakeRect(0, 0, bounds.size.width - 48, 48));
    NSBezierPath *body = [NSBezierPath bezierPathWithRoundedRect:
        NSMakeRect(0, 48, bounds.size.width, bounds.size.height - 48) xRadius:12 yRadius:12];
    [body fill];
    NSRectFill(NSMakeRect(0, 48, bounds.size.width, 16));
    NSRectFill(NSMakeRect(0, 48, 16, bounds.size.height - 48));
    [rgb(0x3c3d43) setFill];
    NSRectFill(NSMakeRect(0, 48, bounds.size.width, 1));
    [@"Mods" drawAtPoint:NSMakePoint(16, 14) withAttributes:@{
        NSFontAttributeName: [NSFont systemFontOfSize:16 weight:NSFontWeightSemibold],
        NSForegroundColorAttributeName: rgb(0xf2f3f5)
    }];
}

- (CGFloat)label:(NSString *)title x:(CGFloat)x y:(CGFloat)y width:(CGFloat)width size:(CGFloat)size {
    NSTextField *label = [NSTextField wrappingLabelWithString:title];
    label.font = [NSFont systemFontOfSize:size weight:size > 18 ? NSFontWeightSemibold : size > 14 ? NSFontWeightMedium : NSFontWeightRegular];
    label.textColor = rgb(size > 14 ? 0xf2f3f5 : 0xc8c9ce);
    label.preferredMaxLayoutWidth = width;
    CGFloat height = ceil([label.cell cellSizeForBounds:NSMakeRect(0, 0, width, 10000)].height);
    label.frame = NSMakeRect(x, y, width, height);
    [self.body addSubview:label];
    return y + height;
}

- (void)layout {
    [super layout];
    CGFloat width = NSWidth(self.bounds);
    self.scroll.frame = NSMakeRect(0, 49, width, NSHeight(self.bounds) - 49);
    for (NSView *child in self.body.subviews)
        if (![child isKindOfClass:NSControl.class] || ![self.controls containsObject:(NSControl *)child]) [child removeFromSuperview];
    CGFloat w = MIN(696, width - 48), x = floor((width - w) / 2);
    CGFloat y = [self label:@"Firebird" x:x y:66 width:w size:24] + 30;
    if (self.failure) y = [self label:self.failure x:x y:y width:w size:14] + 16;
    NSUInteger index = 0;
    for (NSDictionary *mod in mods) {
        NSControl *master = self.controls[index++];
        [master setFrameOrigin:NSMakePoint(x + w - 48, y + 1)];
        y = [self label:mod[@"name"] x:x y:y width:w - 68 size:16] + 5;
        if ([mod[@"description"] length])
            y = [self label:mod[@"description"] x:x y:y width:w - 68 size:14];
        y += 14;
        for (NSUInteger i = 0; i < [mod[@"settings"] count]; i++) {
            NSControl *option = self.controls[index++];
            CGFloat cw = NSWidth(option.frame);
            [option setFrameOrigin:NSMakePoint(x + w - cw, y + 17)];
            CGFloat bottom = [self label:option.accessibilityLabel x:x y:y + 19
                                    width:w - cw - 20 size:16];
            y = MAX(y + 58, bottom + 19);
        }
        y += 24;
        NSView *divider = [[NSView alloc] initWithFrame:NSMakeRect(x, y, w, 1)];
        divider.wantsLayer = YES;
        divider.layer.backgroundColor = rgb(0x404147).CGColor;
        [self.body addSubview:divider positioned:NSWindowBelow relativeTo:nil];
        y += 32;
    }
    y = [self label:@"Quit and reopen Firebird to apply changes." x:x y:y width:w size:14] + 40;
    [self.body setFrameSize:NSMakeSize(width, y + 16)];
}
@end
